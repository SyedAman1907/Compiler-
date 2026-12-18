import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";

export type CompilerStatusState =
  | "Checking"
  | "Online"
  | "Busy"
  | "Reconnecting"
  | "Offline"
  | "Paused"
  | "Disabled"
  | "Unauthorized";

export interface CompilerStatusInfo {
  state: CompilerStatusState;
  message: string;
  canExecute: boolean;
  provider?: string;
  interactiveSupported: boolean;
  activeContainers: number;
  maxConcurrentContainers: number;
  lastCheckedAt: string | null;
  retryNow: () => void;
}

const BACKOFF_MS = [1000, 2000, 4000];

export function useCompilerStatus(): CompilerStatusInfo {
  const [state, setState] = useState<CompilerStatusState>("Checking");
  const [message, setMessage] = useState("Checking compiler availability...");
  const [activeContainers, setActiveContainers] = useState(0);
  const [maxConcurrentContainers, setMaxConcurrentContainers] = useState(2);
  const [providerName, setProviderName] = useState<string>("judge0");
  const [interactiveSupported, setInteractiveSupported] = useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);

  const prevStateRef = useRef<CompilerStatusState>("Checking");
  const failureCountRef = useRef(0);
  const inFlightRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);

  const updateState = useCallback((next: CompilerStatusState, msg: string) => {
    prevStateRef.current = next;
    setState(next);
    setMessage(msg);
    setLastCheckedAt(new Date().toISOString());
  }, []);

  const checkHealth = useCallback(
    async (manual = false) => {
      if (inFlightRef.current && !manual) return;
      if (manual && abortRef.current) {
        abortRef.current.abort();
      }
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      inFlightRef.current = true;

      try {
        const res = await api.get("/compiler/health", {
          signal: controller.signal,
          timeout: 8000,
        });
        const d = res.data?.data || res.data || {};
        const active = Number(d.activeContainers ?? 0);
        const maxC = Number(d.maxConcurrentContainers ?? 2);
        setActiveContainers(active);
        setMaxConcurrentContainers(maxC);
        if (d.provider) setProviderName(String(d.provider));
        setInteractiveSupported(d.interactiveSupported === true || d.provider === "docker");

        if (!d.healthy) {
          throw new Error(d.message || "Compiler execution engine unreachable");
        }

        if (d.paused) {
          failureCountRef.current = 0;
          updateState("Paused", d.message || "Compiler execution is temporarily paused by administrator.");
          return;
        }

        if (!d.executionEnabled) {
          failureCountRef.current = 0;
          updateState("Disabled", d.message || "Compiler execution is disabled by configuration.");
          return;
        }

        if (d.authorizedForUser === false) {
          failureCountRef.current = 0;
          updateState(
            "Unauthorized",
            "Execution is restricted to authorized demonstration accounts. You can still edit and save code."
          );
          return;
        }

        failureCountRef.current = 0;
        if (active >= maxC && maxC > 0) {
          updateState("Busy", `All ${maxC} execution containers are busy. Requests will queue.`);
        } else {
          updateState("Online", d.message || "Docker compiler engine connected");
        }
      } catch (err: any) {
        if (controller.signal.aborted) return;
        failureCountRef.current += 1;
        const attempt = failureCountRef.current;

        if (attempt <= BACKOFF_MS.length && (prevStateRef.current === "Online" || prevStateRef.current === "Busy" || prevStateRef.current === "Reconnecting")) {
          const jitter = Math.floor(Math.random() * 500);
          updateState(
            "Reconnecting",
            `Reconnecting to compiler engine (attempt ${attempt}/${BACKOFF_MS.length})...`
          );
          timerRef.current = window.setTimeout(() => {
            void checkHealth(false);
          }, BACKOFF_MS[attempt - 1] + jitter);
        } else {
          updateState(
            "Offline",
            err?.response?.data?.message || err?.message || "Compiler engine is offline. Offline editing and autosave remain active."
          );
        }
      } finally {
        if (abortRef.current === controller) {
          inFlightRef.current = false;
        }
      }
    },
    [updateState]
  );

  const userId = useAuthStore((s) => s.user?.id);

  useEffect(() => {
    void checkHealth(false);
    const interval = window.setInterval(() => {
      void checkHealth(false);
    }, 20000);

    return () => {
      window.clearInterval(interval);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (abortRef.current) abortRef.current.abort();
    };
  }, [checkHealth, userId]);

  return {
    state,
    message,
    canExecute: state === "Online" || state === "Busy",
    provider: providerName,
    interactiveSupported,
    activeContainers,
    maxConcurrentContainers,
    lastCheckedAt,
    retryNow: () => void checkHealth(true),
  };
}
