import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { getSocket } from "@/services/socket";
import { createClipboardDeduper, type ClipboardViolationType } from "@/features/student/compiler/clipboardGuard";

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
  suppressBlur?: boolean;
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

function getStoredLeaseToken(sessionId: string | null): string | null {
  if (!sessionId) return null;
  try {
    return sessionStorage.getItem(`rgmcse_lease_token:${sessionId}`);
  } catch {
    return null;
  }
}

function setStoredLeaseToken(sessionId: string | null, token: string | null) {
  if (!sessionId) return;
  try {
    if (token) sessionStorage.setItem(`rgmcse_lease_token:${sessionId}`, token);
    else sessionStorage.removeItem(`rgmcse_lease_token:${sessionId}`);
  } catch {}
}

function resolveViolationUrl(): string {
  const base = String(api.defaults.baseURL || "/api").replace(/\/+$/, "");
  return `${base}/portal/assessment/violation`;
}

function queuePendingViolation(payload: any) {
  try {
    const raw = localStorage.getItem(PENDING_VIOLATIONS_KEY);
    const list = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? [...list.slice(-19), payload] : [payload];
    localStorage.setItem(PENDING_VIOLATIONS_KEY, JSON.stringify(next));
  } catch {}
}

function buildBanner(
  vc: number,
  maxV: number,
  isSuspended: boolean,
  compilerAccessStatus?: string
): string | null {
  if (compilerAccessStatus === "SUSPENDED") {
    return "COMPILER ACCESS SUSPENDED — Your violation has been approved (24h).";
  }
  if (isSuspended || vc >= maxV) {
    return `ANTI-CHEATING VIOLATION DETECTED (${vc}/${maxV}) — Temporarily locked pending assigned faculty review.`;
  }
  if (vc > 0 && vc < maxV) {
    return vc === maxV - 1
      ? `FINAL WARNING (${vc}/${maxV}) — Next violation will temporarily lock execution.`
      : `WARNING (${vc}/${maxV}) — Follow integrity rules and stay in fullscreen.`;
  }
  return null;
}

export function useAssessmentGuard({
  policy,
  code,
  language,
  problemId,
  isExecuting = false,
  requireFullscreenViolation = false,
  isCompleted = false,
  suppressBlur = false,
}: UseAssessmentGuardOptions) {
  const { user, token } = useAuthStore();
  const [violationCount, setViolationCount] = useState(0);
  const [isSuspended, setIsSuspended] = useState(false);
  const [violationBanner, setViolationBanner] = useState<string | null>(null);
  const [leaseConflict, setLeaseConflict] = useState(false);

  const leaseTokenRef = useRef<string | null>(null);
  const focusIncidentActiveRef = useRef<boolean>(false);
  const wasFullscreenRef = useRef<boolean>(false);
  const clipboardDeduperRef = useRef(createClipboardDeduper(600));
  const codeRef = useRef(code);
  const langRef = useRef(language);
  const probRef = useRef(problemId);
  const execRef = useRef(isExecuting);
  const completedRef = useRef(isCompleted);
  const suppressBlurRef = useRef(suppressBlur);
  const tokenRef = useRef(token);
  const policyRef = useRef(policy);
  const isSuspendedRef = useRef(isSuspended);
  const violationCountRef = useRef(violationCount);

  codeRef.current = code;
  langRef.current = language;
  probRef.current = problemId;
  execRef.current = isExecuting;
  completedRef.current = isCompleted;
  suppressBlurRef.current = suppressBlur;
  tokenRef.current = token;
  policyRef.current = policy;
  isSuspendedRef.current = isSuspended;
  violationCountRef.current = violationCount;

  const applyPolicyState = useCallback((p: AssessmentPolicyData) => {
    const vc = Number(p.violationCount || 0);
    const maxV = Number(p.maxViolations || 3);
    const locked = Boolean(p.isSuspended) || vc >= maxV;
    setViolationCount(vc);
    setIsSuspended(locked);
    violationCountRef.current = vc;
    isSuspendedRef.current = locked;
    setViolationBanner(buildBanner(vc, maxV, locked, p.compilerAccessStatus));
  }, []);

  useEffect(() => {
    if (policy) applyPolicyState(policy);
  }, [policy, applyPolicyState]);

  const syncPolicyFromServer = useCallback(async () => {
    try {
      const res = await api.get("/portal/assessment/policy");
      if (res.data?.data) applyPolicyState(res.data.data);
    } catch {}
  }, [applyPolicyState]);

  const sendViolationPayload = useCallback(async (payload: any) => {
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
  }, []);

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
            const maxV = Number(d.maxViolations || policyRef.current?.maxViolations || 3);
            const locked = Boolean(d.isSuspended) || d.violationCount >= maxV;
            setViolationCount(d.violationCount);
            violationCountRef.current = d.violationCount;
            setIsSuspended(locked);
            isSuspendedRef.current = locked;
            setViolationBanner(buildBanner(d.violationCount, maxV, locked));
          }
        } catch {
          queuePendingViolation(item);
        }
      }
    } catch {}
  }, [sendViolationPayload]);

  const reportViolation = useCallback(
    async (type: string, description: string) => {
      const p = policyRef.current;
      if (!p?.antiCheatingEnabled || isSuspendedRef.current || completedRef.current) return;
      const maxV = Number(p.maxViolations || 3);
      if (violationCountRef.current >= maxV) {
        setIsSuspended(true);
        isSuspendedRef.current = true;
        return;
      }

      const now = Date.now();
      const eventId = `${p.sessionId || "session"}-${type}-${now}-${Math.random().toString(36).slice(2, 8)}`;
      const payload = {
        eventId,
        type,
        description,
        code: codeRef.current,
        language: langRef.current,
        problemId: probRef.current || undefined,
      };

      // Optimistic immediate UI warning (never permanently lock before server confirms)
      const optimisticCount = Math.min(maxV, violationCountRef.current + 1);
      setViolationCount(optimisticCount);
      violationCountRef.current = optimisticCount;
      setViolationBanner(buildBanner(optimisticCount, maxV, false));

      if (!navigator.onLine) {
        queuePendingViolation(payload);
        return;
      }

      try {
        const d = await sendViolationPayload(payload);
        if (d) {
          const serverVc = Number(d.violationCount ?? violationCountRef.current);
          const serverMax = Number(d.maxViolations || maxV);
          const serverLocked = Boolean(d.isSuspended) || serverVc >= serverMax;
          setViolationCount(serverVc);
          violationCountRef.current = serverVc;
          setIsSuspended(serverLocked);
          isSuspendedRef.current = serverLocked;
          setViolationBanner(buildBanner(serverVc, serverMax, serverLocked));
        }
      } catch {
        queuePendingViolation(payload);
        void syncPolicyFromServer();
      }
    },
    [sendViolationPayload, syncPolicyFromServer]
  );

  // Deduplicated clipboard violation entry point shared by Monaco, fallback
  // textarea, and interactive console runtime input.
  const reportClipboardViolation = useCallback(
    (type: ClipboardViolationType, description: string) => {
      if (!clipboardDeduperRef.current(type)) return;
      void reportViolation(type, description);
    },
    [reportViolation]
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

  const acquireLease = useCallback(async (forceTakeover = false) => {
    const p = policyRef.current;
    if (!p?.antiCheatingEnabled || !p.sessionId || p.mode === "PRACTICE") return;
    const tabId = getTabId();
    const existingToken = leaseTokenRef.current || getStoredLeaseToken(p.sessionId);
    try {
      const res = await api.post("/portal/assessment/lease", {
        tabId,
        leaseToken: existingToken || undefined,
        takeover: forceTakeover,
      });
      const d = res.data?.data;
      if (d?.rejected || d?.conflictDetected) {
        // NEVER award anti-cheating strikes for a concurrent tab or reconnect!
        // Keep the original session untouched and let the user explicitly recover if desired.
        setLeaseConflict(true);
        return;
      }
      const nextToken = d?.leaseToken || existingToken || null;
      leaseTokenRef.current = nextToken;
      setStoredLeaseToken(p.sessionId, nextToken);
      setLeaseConflict(false);
    } catch {
      // Transient network error or backend restart must never create a violation or lock
    }
  }, []);

  const takeOverLease = useCallback(async () => {
    await acquireLease(true);
  }, [acquireLease]);

  // Stable lease acquisition + heartbeat keyed strictly by (enabled, sessionId, mode).
  // Survives React remounts, StrictMode, socket reconnects, and periodic policy refetches.
  const activeSessionId = policy?.antiCheatingEnabled && policy.mode !== "PRACTICE" ? policy.sessionId : null;
  const activeMode = policy?.mode || null;
  useEffect(() => {
    if (!activeSessionId || !activeMode || activeMode === "PRACTICE") return;
    leaseTokenRef.current = getStoredLeaseToken(activeSessionId);
    void acquireLease(false);

    const hb = window.setInterval(() => {
      if (!navigator.onLine) return;
      const tabId = getTabId();
      const token = leaseTokenRef.current || getStoredLeaseToken(activeSessionId);
      if (!token) {
        void acquireLease(false);
        return;
      }
      api
        .post("/portal/assessment/heartbeat", {
          leaseToken: token,
          tabId,
          activity: execRef.current ? "EXECUTING" : "CODING",
        })
        .then((res) => {
          if (res.data?.data?.displaced) {
            setLeaseConflict(true);
          } else {
            setLeaseConflict(false);
          }
        })
        .catch(() => {
          // Transient heartbeat error must never generate a violation or banner
        });
    }, 15_000);

    return () => {
      window.clearInterval(hb);
    };
  }, [activeSessionId, activeMode, acquireLease]);

  // Immediate incident-based tab switch, fullscreen exit, window blur, and retry listeners
  useEffect(() => {
    if (!policy?.antiCheatingEnabled || isSuspended) {
      return;
    }

    const triggerFocusIncident = (type: string, description: string) => {
      if (completedRef.current || focusIncidentActiveRef.current) return;
      focusIncidentActiveRef.current = true;
      void reportViolation(type, description);
    };

    const resetFocusIncidentOnReturn = () => {
      if (document.visibilityState === "visible" && document.hasFocus()) {
        focusIncidentActiveRef.current = false;
        void flushPendingViolations();
        void syncPolicyFromServer();
      }
    };

    const onVisibility = () => {
      if (completedRef.current) return;
      if (document.visibilityState === "hidden") {
        triggerFocusIncident("TAB_SWITCH", "External tab switching detected");
      } else {
        resetFocusIncidentOnReturn();
      }
    };

    const onWindowFocus = () => {
      resetFocusIncidentOnReturn();
    };

    const onWindowBlur = () => {
      if (completedRef.current || suppressBlurRef.current) return;
      window.setTimeout(() => {
        if (completedRef.current || suppressBlurRef.current) return;
        // Ignore transient internal focus shifts (e.g., navigation drawer, selects, Monaco portals).
        // Genuine tab switches are always caught immediately by visibilitychange.
        if (!document.hasFocus() && document.visibilityState === "hidden") {
          triggerFocusIncident("WINDOW_FOCUS_LOST", "External window focus loss detected");
        }
      }, 250);
    };

    const onFullscreenChange = () => {
      if (!requireFullscreenViolation || completedRef.current) return;
      const inFs = Boolean(document.fullscreenElement);
      if (inFs) {
        wasFullscreenRef.current = true;
        resetFocusIncidentOnReturn();
      } else if (wasFullscreenRef.current) {
        wasFullscreenRef.current = false;
        triggerFocusIncident("FULLSCREEN_EXIT", "Exited mandatory fullscreen");
      }
    };

    if (requireFullscreenViolation && document.fullscreenElement) {
      wasFullscreenRef.current = true;
    }

    const onOnline = () => {
      void flushPendingViolations();
      void syncPolicyFromServer();
    };

    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("focus", onWindowFocus);
    window.addEventListener("blur", onWindowBlur);
    window.addEventListener("online", onOnline);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("focus", onWindowFocus);
      window.removeEventListener("blur", onWindowBlur);
      window.removeEventListener("online", onOnline);
    };
  }, [policy?.antiCheatingEnabled, isSuspended, reportViolation, requireFullscreenViolation, flushPendingViolations, syncPolicyFromServer]);

  return {
    violationCount,
    maxViolations: policy?.maxViolations || 5,
    isSuspended,
    violationBanner,
    leaseConflict,
    reportViolation,
    reportClipboardViolation,
    takeOverLease,
  };
}
