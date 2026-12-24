import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { useAuthStore } from "@/stores/authStore";
import { getSocket } from "@/services/socket";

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

const PENDING_VIOLATIONS_KEY = "rgmcse_pending_violations_v1";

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

function resolveViolationUrl(): string {
  const base = String(api.defaults.baseURL || "/api").replace(/\/+$/, "");
  return `${base}/portal/assessment/violation`;
}

function queuePendingViolation(payload: any) {
  try {
    const raw = localStorage.getItem(PENDING_VIOLATIONS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? [...list.slice(-9), payload] : [payload];
    localStorage.setItem(PENDING_VIOLATIONS_KEY, JSON.stringify(next));
  } catch {}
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
  const { user, token } = useAuthStore();
  const [violationCount, setViolationCount] = useState(0);
  const [isSuspended, setIsSuspended] = useState(false);
  const [violationBanner, setViolationBanner] = useState<string | null>(null);
  const [leaseConflict, setLeaseConflict] = useState(false);

  const leaseTokenRef = useRef<string | null>(null);
  const incidentActiveRef = useRef<boolean>(false);
  const wasFullscreenRef = useRef<boolean>(false);
  const codeRef = useRef(code);
  const langRef = useRef(language);
  const probRef = useRef(problemId);
  const execRef = useRef(isExecuting);
  const completedRef = useRef(isCompleted);
  const tokenRef = useRef(token);

  codeRef.current = code;
  langRef.current = language;
  probRef.current = problemId;
  execRef.current = isExecuting;
  completedRef.current = isCompleted;
  tokenRef.current = token;

  const applyPolicyState = useCallback((p: AssessmentPolicyData) => {
    const vc = p.violationCount || 0;
    const maxV = p.maxViolations || 3;
    setViolationCount(vc);
    setIsSuspended(Boolean(p.isSuspended));
    if (p.compilerAccessStatus === "SUSPENDED") {
      setViolationBanner("COMPILER ACCESS SUSPENDED — Your violation has been approved (24h).");
    } else if (p.isSuspended) {
      setViolationBanner(`ANTI-CHEATING VIOLATION DETECTED (${vc}/${maxV}) — Temporarily locked pending assigned faculty review.`);
    } else if (vc > 0 && vc < maxV) {
      setViolationBanner(
        vc === maxV - 1
          ? `FINAL WARNING (${vc}/${maxV}) — Next violation will temporarily lock execution.`
          : `WARNING (${vc}/${maxV}) — Stay in fullscreen and do not switch tabs.`
      );
    } else {
      setViolationBanner(null);
    }
  }, []);

  useEffect(() => {
    if (policy) applyPolicyState(policy);
  }, [policy, applyPolicyState]);

  const syncPolicyFromServer = useCallback(async () => {
    if (!policy?.antiCheatingEnabled) return;
    try {
      const res = await api.get("/portal/assessment/policy");
      if (res.data?.data) applyPolicyState(res.data.data);
    } catch {}
  }, [policy?.antiCheatingEnabled, applyPolicyState]);

  const sendViolationPayload = useCallback(
    async (payload: any) => {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (tokenRef.current) headers.Authorization = `Bearer ${tokenRef.current}`;

      const res = await fetch(resolveViolationUrl(), {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
        credentials: "include",
        keepalive: true,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return json?.data;
    },
    []
  );

  const flushPendingViolations = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      const raw = localStorage.getItem(PENDING_VIOLATIONS_KEY);
      if (!raw) return;
      const list = JSON.parse(raw);
      if (!Array.isArray(list) || list.length === 0) return;
      localStorage.removeItem(PENDING_VIOLATIONS_KEY);
      for (const item of list) {
        try {
          const d = await sendViolationPayload(item);
          if (d && typeof d.violationCount === "number") {
            setViolationCount(d.violationCount);
            if (d.isSuspended) setIsSuspended(true);
          }
        } catch {
          queuePendingViolation(item);
        }
      }
    } catch {}
  }, [sendViolationPayload]);

  const reportViolation = useCallback(
    async (type: string, description: string) => {
      if (!policy?.antiCheatingEnabled || isSuspended) return;
      const now = Date.now();
      const payload = {
        eventId: `${policy.sessionId || "session"}-${now}-${Math.random().toString(36).slice(2, 7)}`,
        type,
        description,
        code: codeRef.current,
        language: langRef.current,
        problemId: probRef.current || undefined,
      };

      if (!navigator.onLine) {
        queuePendingViolation(payload);
        return;
      }

      try {
        const d = await sendViolationPayload(payload);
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
        queuePendingViolation(payload);
      }
    },
    [policy, isSuspended, sendViolationPayload]
  );

  // Socket.IO real-time synchronization for violation decisions & updates
  useEffect(() => {
    if (!token || !user?.id) return;
    const sock = getSocket(token);
    const onReviewed = (ev: any) => {
      if (ev?.studentUserId && ev.studentUserId !== user.id) return;
      void syncPolicyFromServer();
    };
    const onRecorded = (ev: any) => {
      if (ev?.userId && ev.userId !== user.id) return;
      void syncPolicyFromServer();
    };
    sock.on("violation:reviewed", onReviewed);
    sock.on("violation:recorded", onRecorded);
    return () => {
      sock.off("violation:reviewed", onReviewed);
      sock.off("violation:recorded", onRecorded);
    };
  }, [token, user?.id, syncPolicyFromServer]);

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

  // Immediate incident-based tab switch, fullscreen exit, window blur, and retry listeners
  useEffect(() => {
    if (!policy?.antiCheatingEnabled || isSuspended) {
      return;
    }

    const triggerIncident = (type: string, description: string) => {
      if (completedRef.current || incidentActiveRef.current) return;
      incidentActiveRef.current = true;
      void reportViolation(type, description);
    };

    const resetIncidentOnReturn = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) {
        incidentActiveRef.current = false;
        void flushPendingViolations();
        void syncPolicyFromServer();
      }
    };

    const onVisibility = () => {
      if (completedRef.current) return;
      if (document.visibilityState === "hidden") {
        triggerIncident("TAB_SWITCH", "External tab switching detected");
      } else {
        resetIncidentOnReturn();
      }
    };

    const onWindowFocus = () => {
      resetIncidentOnReturn();
    };

    const onWindowBlur = () => {
      if (completedRef.current) return;
      window.setTimeout(() => {
        if (!document.hasFocus() && !completedRef.current) {
          triggerIncident("WINDOW_BLUR", "External window focus loss detected");
        }
      }, 120);
    };

    const onPageHide = () => {
      if (completedRef.current) return;
      triggerIncident("PAGE_EXIT", "Navigated away from monitored browser page");
    };

    const onFullscreenChange = () => {
      if (!requireFullscreenViolation || completedRef.current) return;
      const inFs = Boolean(document.fullscreenElement);
      if (inFs) {
        wasFullscreenRef.current = true;
        resetIncidentOnReturn();
      } else if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        triggerIncident("FULLSCREEN_EXIT", "Exited mandatory fullscreen");
      }
    };

    if (requireFullscreenViolation && document.fullscreenElement) {
      wasFullscreenRef.current = true;
    }

    const onOnline = () => {
      void flushPendingViolations();
      void syncPolicyFromServer();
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
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("online", onOnline);
    document.addEventListener("copy", onClipboard);
    document.addEventListener("paste", onClipboard);
    document.addEventListener("cut", onClipboard);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("copy", onClipboard);
      document.removeEventListener("paste", onClipboard);
      document.removeEventListener("cut", onClipboard);
    };
  }, [policy, isSuspended, reportViolation, requireFullscreenViolation, flushPendingViolations, syncPolicyFromServer]);

  return {
    violationCount,
    maxViolations: policy?.maxViolations || 3,
    isSuspended,
    violationBanner,
    leaseConflict,
    reportViolation,
  };
}
