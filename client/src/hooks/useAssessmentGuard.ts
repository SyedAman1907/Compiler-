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
  const [leaseConflict, setLeaseConflict] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(Boolean(document.fullscreenElement));
  const [fullscreenRequired, setFullscreenRequired] = useState<boolean>(false);

  const leaseTokenRef = useRef<string | null>(null);
  const lastViolationTsRef = useRef<number>(0);
  const lastFullscreenTsRef = useRef<number>(0);
  const codeRef = useRef(code);
  const langRef = useRef(language);
  const probRef = useRef(problemId);
  const execRef = useRef(isExecuting);

  codeRef.current = code;
  langRef.current = language;
  probRef.current = problemId;
  execRef.current = isExecuting;

  // Update fullscreen-required flag based on policy.
  // Fullscreen is mandatory across PRACTICE / LAB / CONTEST when requireFullscreen is true.
  useEffect(() => {
    setFullscreenRequired(
      Boolean(
        policy?.requireFullscreen &&
          policy.antiCheatingEnabled &&
          policy.sessionId &&
          policy.requireFullscreen
      )
    );
  }, [policy]);

  useEffect(() => {
    if (policy) {
      const vc = policy.violationCount || 0;
      const maxV = policy.maxViolations || 1;
      setViolationCount(vc);
      setIsSuspended(Boolean(policy.isSuspended));
      if (policy.compilerAccessStatus === "SUSPENDED") {
        setViolationBanner("COMPILER ACCESS SUSPENDED — Your violation has been approved (24h).");
      } else if (policy.isSuspended) {
        setViolationBanner("ANTI-CHEATING VIOLATION DETECTED — Temporarily locked pending review.");
      } else if (policy.lastViolation?.reviewStatus === "DISMISSED") {
        setViolationBanner("VIOLATION DENIED — Your compiler access has been restored.");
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
          const maxV = d.maxViolations || policy.maxViolations || 1;
          if (d.isSuspended) {
            setIsSuspended(true);
            setViolationBanner(
              `ANTI-CHEATING VIOLATION DETECTED (${d.violationCount}/${maxV}) — Temporarily locked pending faculty/HOD review.`
            );
          } else {
            setViolationBanner(
              `Warning ${d.violationCount}/${maxV} — External tab switching detected.`
            );
          }
        }
      } catch {
        // Network failures alone must never trigger false cheating penalties
      }
    },
    [policy, isSuspended]
  );

  // Report fullscreen state to server + broadcast via Socket.IO
  const reportFullscreenState = useCallback(
    async (entered: boolean) => {
      if (!policy?.antiCheatingEnabled || !policy.sessionId) return;
      if (!navigator.onLine) return;
      const now = Date.now();
      if (now - lastFullscreenTsRef.current < 1000) return; // debounce 1s
      lastFullscreenTsRef.current = now;

      setIsFullscreen(entered);

      try {
        await api.post("/portal/assessment/fullscreen", {
          entered,
          mode: policy.mode,
          sessionId: policy.sessionId,
          problemId: probRef.current || undefined,
          code: codeRef.current,
          language: langRef.current,
        });
      } catch {
        // Ignore network failures for fullscreen reporting
      }
    },
    [policy]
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

  // External tab switch, pagehide, clipboard, fullscreen, blur/focus listeners
  useEffect(() => {
    if (!policy?.antiCheatingEnabled || isSuspended) {
      return;
    }

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        void reportViolation("TAB_SWITCH", "External tab switching detected");
      }
    };

    const onPageHide = () => {
      void reportViolation("PAGE_EXIT", "Navigated away from monitored browser page");
    };

    const onFullscreenChange = () => {
      const nowInFullscreen = Boolean(document.fullscreenElement);
      if (nowInFullscreen !== isFullscreen) {
        // Report fullscreen state change to server (records violation on exit if applicable)
        void reportFullscreenState(nowInFullscreen);
      }
    };

    const onFullscreenError = () => {
      // Fullscreen request was rejected by the browser — not a violation, but the
      // student must use the Enter Fullscreen button to proceed.
      setIsFullscreen(false);
      setFullscreenRequired(true);
    };

    const onBlur = () => {
      // If we lose focus while in fullscreen, check if we actually exited
      if (isFullscreen && !document.fullscreenElement) {
        setIsFullscreen(false);
        void reportFullscreenState(false);
      }
    };

    const onFocus = () => {
      // Re-sync fullscreen state on regain focus
      const nowInFullscreen = Boolean(document.fullscreenElement);
      if (nowInFullscreen !== isFullscreen) {
        setIsFullscreen(nowInFullscreen);
        void reportFullscreenState(nowInFullscreen);
      }
    };

    const onClipboard = (e: ClipboardEvent) => {
      if (policy.allowClipboard === false) {
        const target = e.target as HTMLElement | null;
        if (target && target.tagName === "INPUT") return;
        e.preventDefault();
        toast.warning("External copy/paste is restricted in this session.");
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("fullscreenerror", onFullscreenError);
    window.addEventListener("blur", onBlur);
    window.addEventListener("focus", onFocus);
    document.addEventListener("copy", onClipboard);
    document.addEventListener("paste", onClipboard);
    document.addEventListener("cut", onClipboard);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("fullscreenerror", onFullscreenError);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("copy", onClipboard);
      document.removeEventListener("paste", onClipboard);
      document.removeEventListener("cut", onClipboard);
    };
  }, [
    policy,
    isSuspended,
    reportViolation,
    reportFullscreenState,
    isFullscreen,
  ]);

  return {
    violationCount,
    maxViolations: policy?.maxViolations || 1,
    isSuspended,
    violationBanner,
    leaseConflict,
    isFullscreen,
    fullscreenRequired,
    reportFullscreenState,
  };
}
