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
  remainingSeconds: number | null;
  autoSubmittedAt: string | null;
}

interface UseAssessmentGuardOptions {
  policy?: AssessmentPolicyData | null;
  code: string;
  language: string;
  problemId: string | null;
  isExecuting?: boolean;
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
}: UseAssessmentGuardOptions) {
  const [violationCount, setViolationCount] = useState(0);
  const [isSuspended, setIsSuspended] = useState(false);
  const [violationBanner, setViolationBanner] = useState<string | null>(null);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(() => Boolean(document.fullscreenElement));
  const [leaseConflict, setLeaseConflict] = useState(false);

  const leaseTokenRef = useRef<string | null>(null);
  const lastViolationTsRef = useRef<number>(0);
  const codeRef = useRef(code);
  const langRef = useRef(language);
  const probRef = useRef(problemId);
  const execRef = useRef(isExecuting);

  codeRef.current = code;
  langRef.current = language;
  probRef.current = problemId;
  execRef.current = isExecuting;

  useEffect(() => {
    if (policy) {
      setViolationCount(policy.violationCount || 0);
      setIsSuspended(Boolean(policy.isSuspended));
    }
  }, [policy]);

  const enterFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
      }
      setIsFullscreen(true);
    } catch {
      toast.info("Please allow fullscreen in your browser to continue the restricted assessment.");
    }
  }, []);

  const reportViolation = useCallback(
    async (type: string, description: string) => {
      if (!policy?.antiCheatingEnabled || isSuspended) return;
      // Do not penalize while code execution / output modal / network is disconnected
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
              `Assessment attempt locked (${d.violationCount}/${maxV} violations). Your latest code has been preserved.`
            );
          } else if (d.action === "FINAL_WARNING") {
            setViolationBanner(
              `Final Warning (${d.violationCount}/${maxV}): Next confirmed violation will auto-submit and lock this attempt.`
            );
          } else if (d.action === "WARNING") {
            setViolationBanner(
              `Warning (${d.violationCount}/${maxV}): Leaving the assessment workspace is monitored.`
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

  // Tab switch, blur, fullscreen exit, clipboard, and pagehide listeners
  useEffect(() => {
    const onFullscreenChange = () => {
      const fs = Boolean(document.fullscreenElement);
      setIsFullscreen(fs);
      if (!fs && policy?.antiCheatingEnabled && policy.requireFullscreen && !isSuspended) {
        void reportViolation("FULLSCREEN_EXIT", "Exited fullscreen mode during restricted assessment");
      }
    };

    document.addEventListener("fullscreenchange", onFullscreenChange);

    if (!policy?.antiCheatingEnabled || isSuspended) {
      return () => {
        document.removeEventListener("fullscreenchange", onFullscreenChange);
      };
    }

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        void reportViolation("TAB_SWITCH", "Switched browser tab during monitored assessment");
      }
    };

    let blurTimer: number | null = null;
    const onBlur = () => {
      // Grace period (1500ms) so transient permission dialogs / Monaco widgets do not fire false violations
      if (document.visibilityState === "visible") {
        if (blurTimer) window.clearTimeout(blurTimer);
        blurTimer = window.setTimeout(() => {
          if (!document.hasFocus() && document.visibilityState === "visible") {
            void reportViolation("WINDOW_BLUR", "Window lost focus during monitored assessment");
          }
        }, 1500);
      }
    };
    const onFocus = () => {
      if (blurTimer) {
        window.clearTimeout(blurTimer);
        blurTimer = null;
      }
    };

    const onPageHide = () => {
      void reportViolation("PAGE_EXIT", "Navigated away from assessment workspace");
    };

    const onClipboard = (e: ClipboardEvent) => {
      if (policy.allowClipboard === false) {
        const target = e.target as HTMLElement | null;
        // Allow runtime stdin input & normal form inputs outside the code editor
        if (target && target.tagName === "INPUT") return;
        e.preventDefault();
        toast.warning("Copy/Paste is restricted in this assessment.");
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("copy", onClipboard);
    document.addEventListener("paste", onClipboard);
    document.addEventListener("cut", onClipboard);

    return () => {
      if (blurTimer) window.clearTimeout(blurTimer);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("copy", onClipboard);
      document.removeEventListener("paste", onClipboard);
      document.removeEventListener("cut", onClipboard);
    };
  }, [policy, isSuspended, reportViolation]);

  return {
    violationCount,
    maxViolations: policy?.maxViolations || 3,
    isSuspended,
    violationBanner,
    isFullscreen,
    needsFullscreenGate: Boolean(policy?.requireFullscreen && !isFullscreen && !isSuspended),
    leaseConflict,
    enterFullscreen,
  };
}
