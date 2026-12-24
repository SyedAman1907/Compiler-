import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export interface AssessmentPolicyData {
  mode: "PRACTICE" | "LAB" | "CONTEST";
  sessionId: string | null;
  scheduleOrContestId: string | null;
  title: string | null;
  registrationNumber: string | null;
  antiCheatingEnabled: boolean;
  maxViolations: number;
  requireFullscreen: boolean;
  allowClipboard: boolean;
  showWatermark: boolean;
  allowAi: boolean;
  allowDiscussions: boolean;
  violationCount: number;
  isSuspended: boolean;
  compilerAccessStatus?: "ACTIVE" | "REVIEW_LOCKED" | "SUSPENDED" | "ACTIVE_AFTER_EXPIRY";
  suspensionStartAt?: string | null;
  suspensionExpiresAt?: string | null;
  lastViolation?: {
    type: string;
    timestamp: string;
    reviewStatus: string;
    reviewNotes?: string | null;
    reviewedAt?: string | null;
  } | null;
  remainingSeconds: number | null;
  autoSubmittedAt: string | null;
}

interface UseAssessmentGuardOptions {
  policy?: AssessmentPolicyData | null;
  code: string;
  language: string;
  problemId: string | null;
  isExecuting?: boolean;
  requireFullscreenViolation?: boolean;
  isCompleted?: boolean;
}

function getTabId(): string {
  try {
    let id = sessionStorage.getItem("rgmcse_tab_id");
    if (!id) {
      id = `tab-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem("rgmcse_tab_id", id);
    }
    return id;
  } catch {
    return "tab-default";
  }
}

export function useAssessmentGuard({
  policy,
  code,
  language,
  problemId,
  isExecuting = false,
  requireFullscreenViolation = false,
  isCompleted = false,
}: UseAssessmentGuardOptions) {
  const [violationCount, setViolationCount] = useState(0);
  const [isSuspended, setIsSuspended] = useState(false);
  const [violationBanner, setViolationBanner] = useState<string | null>(null);
  const [leaseConflict, setLeaseConflict] = useState(false);

  const leaseTokenRef = useRef<string | null>(null);
  const lastViolationTsRef = useRef<number>(0);
  const wasFullscreenRef = useRef<boolean>(false);
  const codeRef = useRef(code);
  const langRef = useRef(language);
  const probRef = useRef(problemId);
  const execRef = useRef(isExecuting);
  const completedRef = useRef(isCompleted);

  codeRef.current = code;
  langRef.current = language;
  probRef.current = problemId;
  execRef.current = isExecuting;
  completedRef.current = isCompleted;

  useEffect(() => {
    if (policy) {
      const vc = policy.violationCount || 0;
      const maxV = policy.maxViolations || 3;
      setViolationCount(vc);
      setIsSuspended(Boolean(policy.isSuspended));
      if (policy.compilerAccessStatus === "SUSPENDED") {
        setViolationBanner("COMPILER ACCESS SUSPENDED — Your violation has been approved (24h).");
      } else if (policy.isSuspended) {
        setViolationBanner(`ANTI-CHEATING VIOLATION DETECTED (${vc}/${maxV}) — Temporarily locked pending review.`);
      } else if (vc > 0 && vc < maxV) {
        setViolationBanner(
          vc === maxV - 1
            ? `FINAL WARNING (${vc}/${maxV}) — Next violation will temporarily lock execution.`
            : `WARNING (${vc}/${maxV}) — Stay in fullscreen and do not switch tabs.`
        );
      } else {
        setViolationBanner(null);
      }
    }
  }, [policy]);

  const reportViolation = useCallback(
    async (type: string, description: string) => {
      if (!policy?.antiCheatingEnabled || isSuspended) return;
      if (!navigator.onLine) return;
      const now = Date.now();
      if (now - lastViolationTsRef.current < 5000) return;
      lastViolationTsRef.current = now;

      try {
        const res = await api.post("/portal/assessment/violation", {
          eventId: `${policy.sessionId}-${now}`,
          type,
          description,
          code: codeRef.current,
          language: langRef.current,
          problemId: probRef.current || undefined,
        });
        const d = res.data?.data;
        if (d) {
          setViolationCount(d.violationCount);
          const maxV = d.maxViolations || policy.maxViolations || 3;
          if (d.isSuspended) {
            setIsSuspended(true);
            setViolationBanner(
              `ANTI-CHEATING VIOLATION DETECTED (${d.violationCount}/${maxV}) — Temporarily locked pending assigned faculty review.`
            );
          } else {
            setViolationBanner(
              d.violationCount >= maxV - 1
                ? `FINAL WARNING (${d.violationCount}/${maxV}) — Next violation will temporarily lock execution.`
                : `Warning ${d.violationCount}/${maxV} — Stay in fullscreen and do not switch tabs.`
            );
          }
        }
      } catch {
        // Network failures alone must never trigger false cheating penalties
      }
    },
    [policy, isSuspended]
  );

  // Lease acquisition + heartbeat for multi-tab / multi-device protection
  useEffect(() => {
    if (!policy?.antiCheatingEnabled || !policy.sessionId || policy.mode === "PRACTICE") return;
    let cancelled = false;
    const tabId = getTabId();

    api
      .post("/portal/assessment/lease", { tabId })
      .then((res) => {
        if (cancelled) return;
        const d = res.data?.data;
        leaseTokenRef.current = d?.leaseToken || null;
        if (d?.conflictDetected) {
          setLeaseConflict(true);
          void reportViolation("MULTIPLE_TABS", "Simultaneous assessment tab or device detected");
        }
      })
      .catch(() => {});

    const hb = window.setInterval(() => {
      if (!leaseTokenRef.current || !navigator.onLine) return;
      api
        .post("/portal/assessment/heartbeat", {
          leaseToken: leaseTokenRef.current,
          activity: execRef.current ? "EXECUTING" : "CODING",
        })
        .then((res) => {
          if (res.data?.data?.displaced) {
            setLeaseConflict(true);
            setViolationBanner("Another browser tab or device took over this assessment session.");
          }
        })
        .catch(() => {});
    }, 15_000);

    return () => {
      cancelled = true;
      window.clearInterval(hb);
    };
  }, [policy?.antiCheatingEnabled, policy?.sessionId, policy?.mode, reportViolation]);

  // External tab switch, pagehide, and clipboard listeners (internal navigation & blur ignored)
  useEffect(() => {
    if (!policy?.antiCheatingEnabled || isSuspended) {
      return;
    }

    const onVisibility = () => {
      if (completedRef.current) return;
      if (document.visibilityState === "hidden") {
        void reportViolation("TAB_SWITCH", "External tab switching detected");
      }
    };

    const onPageHide = () => {
      if (completedRef.current) return;
      void reportViolation("PAGE_EXIT", "Navigated away from monitored browser page");
    };

    const onFullscreenChange = () => {
      if (!requireFullscreenViolation || completedRef.current) return;
      const inFs = Boolean(document.fullscreenElement);
      if (inFs) {
        wasFullscreenRef.current = true;
      } else if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        void reportViolation("FULLSCREEN_EXIT", "Exited mandatory fullscreen");
      }
    };

    const onWindowBlur = () => {
      if (completedRef.current) return;
      window.setTimeout(() => {
        if (!document.hasFocus() && !completedRef.current) {
          void reportViolation("WINDOW_BLUR", "External window focus loss detected");
        }
      }, 250);
    };

    if (requireFullscreenViolation && document.fullscreenElement) {
      wasFullscreenRef.current = true;
    }

    const onClipboard = (e: ClipboardEvent) => {
      if (policy.allowClipboard === false) {
        const target = e.target as HTMLElement | null;
        if (target && target.tagName === "INPUT") return;
        e.preventDefault();
        toast.warning("External copy/paste is restricted in this session.");
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("copy", onClipboard);
    document.addEventListener("paste", onClipboard);
    document.addEventListener("cut", onClipboard);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("copy", onClipboard);
      document.removeEventListener("paste", onClipboard);
      document.removeEventListener("cut", onClipboard);
    };
  }, [policy, isSuspended, reportViolation, requireFullscreenViolation]);

  return {
    violationCount,
    maxViolations: policy?.maxViolations || 3,
    isSuspended,
    violationBanner,
    leaseConflict,
    reportViolation,
  };
}
