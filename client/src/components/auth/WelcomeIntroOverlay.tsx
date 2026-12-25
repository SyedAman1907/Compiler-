import { useEffect, useState } from "react";
import { ArrowRight, Play, RotateCcw, Terminal } from "lucide-react";
import { Button } from "@/components/ui/button";

const WELCOME_STORAGE_KEY = "rgmcse_welcome_seen";
const HEADING_LINE = "WELCOME TO";
const MAIN_TITLE = "RGMCET CSE";
const JAVA_CODE = `public class Main {
    public static void main(String[] args) {
        System.out.println("Welcome to RGMCET CSE");
    }
}`;

function highlightJavaLine(line: string) {
  const parts = line.split(
    /(\b(?:public|class|static|void|String|System|out|println|main)\b|"[^"]*")/g
  );
  return parts.map((part, idx) => {
    if (!part) return null;
    if (/^(public|class|static|void)$/.test(part)) {
      return (
        <span key={idx} className="text-[#FF7F50] font-semibold">
          {part}
        </span>
      );
    }
    if (/^(String|System|out|println|main)$/.test(part)) {
      return (
        <span key={idx} className="text-emerald-300">
          {part}
        </span>
      );
    }
    if (part.startsWith('"')) {
      return (
        <span key={idx} className="text-amber-200">
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function hasSeenWelcomeIntro(): boolean {
  try {
    return typeof window !== "undefined" && window.sessionStorage.getItem(WELCOME_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function markWelcomeIntroSeen() {
  try {
    window.sessionStorage.setItem(WELCOME_STORAGE_KEY, "1");
  } catch {
    // ignore storage restriction
  }
}

interface WelcomeIntroOverlayProps {
  open: boolean;
  onComplete: () => void;
}

export function WelcomeIntroOverlay({ open, onComplete }: WelcomeIntroOverlayProps) {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [closing, setClosing] = useState(false);
  const [replaySeed, setReplaySeed] = useState(0);
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    setClosing(false);
    const isReduced = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
    setReducedMotion(isReduced);
    if (isReduced) {
      setElapsedMs(11000);
      return;
    }

    setElapsedMs(0);
    let lastTs = performance.now();
    let rafId = 0;
    let closeTimer: ReturnType<typeof setTimeout> | null = null;
    let triggered = false;

    const tick = (now: number) => {
      if (!document.hidden) {
        const delta = Math.min(80, now - lastTs);
        setElapsedMs((prev) => {
          const next = prev + delta;
          if (next >= 10600 && !triggered) {
            triggered = true;
            setClosing(true);
            closeTimer = setTimeout(() => {
              markWelcomeIntroSeen();
              onComplete();
            }, 480);
          }
          return Math.min(next, 11000);
        });
      }
      lastTs = now;
      if (!triggered) rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
      if (closeTimer) clearTimeout(closeTimer);
    };
  }, [open, replaySeed, onComplete]);

  if (!open) return null;

  const handleDismiss = () => {
    if (closing) return;
    setClosing(true);
    markWelcomeIntroSeen();
    setTimeout(() => onComplete(), 250);
  };

  const handleReplay = () => {
    setClosing(false);
    setElapsedMs(0);
    setReplaySeed((s) => s + 1);
  };

  // Timeline (0–10.6s):
  // 0–0.9s: Logo reveal
  // 0.7–1.8s: "WELCOME TO" typewriter
  // 1.5–2.6s: Extra-large "RGMCET CSE" entrance + coral underline
  // 2.6–8.3s: Java code typewriter
  // 8.3–9.0s: Running indicator
  // 9.0–10.6s: Console output "Welcome to RGMCET CSE" + hold
  const logosVisible = elapsedMs >= 100;
  const welcomeChars =
    elapsedMs < 700
      ? 0
      : elapsedMs >= 1600
      ? HEADING_LINE.length
      : Math.floor(((elapsedMs - 700) / 900) * HEADING_LINE.length);
  const titleVisible = elapsedMs >= 1400;
  const underlineReady = elapsedMs >= 1900;
  const taglineVisible = elapsedMs >= 2100;
  const editorVisible = elapsedMs >= 2300;
  const codeChars =
    elapsedMs < 2600
      ? 0
      : elapsedMs >= 8200
      ? JAVA_CODE.length
      : Math.floor(((elapsedMs - 2600) / 5600) * JAVA_CODE.length);
  const visibleCode = JAVA_CODE.slice(0, codeChars);
  const codeLines = visibleCode.split("\n");
  const isRunning = elapsedMs >= 8200 && elapsedMs < 8900;
  const showOutput = elapsedMs >= 8900;

  return (
    <div
      role="dialog"
      aria-label="RGMCSE Compiler Welcome Introduction"
      aria-modal="true"
      className={`fixed inset-0 z-50 flex flex-col justify-between overflow-y-auto bg-[#F3EADB] text-[#2D493B] transition-all duration-500 ease-out ${
        closing ? "opacity-0 scale-[0.985] pointer-events-none" : "opacity-100 scale-100"
      }`}
    >
      {/* Subtle architectural grid background (pure CSS, zero particles/images) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 opacity-[0.06]"
        style={{
          backgroundImage:
            "linear-gradient(to right, #2D493B 1px, transparent 1px), linear-gradient(to bottom, #2D493B 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      />

      {/* Top Controls */}
      <div className="relative z-10 flex items-center justify-between px-5 py-4 sm:px-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#2D493B]/15 bg-white/80 px-3.5 py-1.5 text-xs font-semibold font-['Quicksand'] text-[#2D493B] shadow-sm">
          <span className="h-2 w-2 rounded-full bg-[#FF7F50]" />
          RGMCSE Compiler
        </div>
        <div className="flex items-center gap-2">
          {!reducedMotion && (
            <button
              type="button"
              onClick={handleReplay}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D493B]/20 bg-white/75 px-3 py-1.5 text-xs font-semibold text-[#2D493B] transition-colors hover:bg-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Replay
            </button>
          )}
          <button
            type="button"
            onClick={handleDismiss}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2D493B]/25 bg-white/90 px-3.5 py-1.5 text-xs font-bold text-[#2D493B] transition-colors hover:bg-[#2D493B] hover:text-[#F3EADB]"
          >
            Skip Intro
          </button>
        </div>
      </div>

      {/* Main Centered Welcome Stage */}
      <div className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-5 py-4 text-center sm:px-8">
        {/* Original Institutional Logos */}
        <div
          className={`flex flex-wrap items-center justify-center gap-5 sm:gap-8 transition-all duration-700 ease-out ${
            logosVisible ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-4"
          }`}
        >
          <img
            src="/assets/branding/rgmcet-logo.jpg"
            alt="RGMCET Official Logo"
            fetchPriority="high"
            className="h-16 w-16 sm:h-24 sm:w-24 rounded-xl border-2 border-[#2D493B]/20 bg-white object-contain p-1 shadow-md"
          />
          <div className="hidden sm:block text-left max-w-md">
            <p className="font-['Quicksand'] text-sm sm:text-base font-bold leading-snug text-[#2D493B]">
              Rajeev Gandhi Memorial College of Engineering &amp; Technology
            </p>
            <p className="font-['Nunito'] text-xs font-semibold text-[#2D493B]/75">
              (Autonomous) • Nandyal, Andhra Pradesh • Dept. of CSE
            </p>
          </div>
          <img
            src="/assets/branding/cse-logo.png"
            alt="Department of CSE Official Logo"
            fetchPriority="high"
            className="h-16 w-auto sm:h-24 rounded-xl border-2 border-[#2D493B]/20 bg-white object-contain p-1.5 shadow-md"
          />
        </div>

        {/* Mobile College Name */}
        <p className="mt-3 sm:hidden font-['Quicksand'] text-xs font-bold text-[#2D493B]">
          Rajeev Gandhi Memorial College of Engineering &amp; Technology (Autonomous)
        </p>

        {/* Animated WELCOME TO + Extra-Large RGMCET CSE Heading */}
        <div className="mt-6 sm:mt-8 space-y-1">
          <p className="h-7 font-['Quicksand'] text-base sm:text-2xl font-bold uppercase tracking-[0.28em] text-[#2D493B]/80">
            {HEADING_LINE.slice(0, welcomeChars)}
            {elapsedMs >= 700 && elapsedMs < 1600 && (
              <span className="ml-0.5 inline-block h-5 w-1 animate-pulse bg-[#FF7F50] align-middle" />
            )}
          </p>

          <h1
            className={`font-['Quicksand'] text-5xl sm:text-7xl lg:text-[96px] font-bold leading-[1.02] tracking-tight text-[#2D493B] transition-all duration-700 ease-out ${
              titleVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-5"
            }`}
          >
            {MAIN_TITLE}
          </h1>

          {/* Animated Coral Underline */}
          <div className="mx-auto mt-2 h-1.5 w-48 sm:w-72 overflow-hidden rounded-full bg-[#2D493B]/10">
            <div
              className="h-full rounded-full bg-[#FF7F50] transition-transform duration-700 ease-out origin-left"
              style={{ transform: underlineReady ? "scaleX(1)" : "scaleX(0)" }}
            />
          </div>

          <p
            className={`pt-3 font-['Nunito'] text-sm sm:text-lg font-bold tracking-wide text-[#2D493B]/85 transition-all duration-700 ${
              taglineVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
            }`}
          >
            Learn. <span className="text-[#FF7F50]">Code.</span> Compete. <span className="text-[#FF7F50]">Excel.</span>
          </p>
        </div>

        {/* Animated Decorative Java Editor */}
        <div
          className={`mt-6 sm:mt-8 w-full max-w-2xl overflow-hidden rounded-2xl border border-[#2D493B]/25 bg-[#1C2E26] text-left text-white shadow-xl transition-all duration-700 ease-out ${
            editorVisible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/10 bg-[#15241D] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#FF7F50]" />
              <span className="h-2.5 w-2.5 rounded-full bg-amber-300/80" />
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
              <span className="ml-2 rounded bg-white/10 px-2 py-0.5 font-mono text-[11px] text-emerald-200">
                Main.java
              </span>
            </div>
            {isRunning ? (
              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#FF7F50]">
                <Play className="h-3 w-3 animate-pulse" /> Compiling &amp; Running...
              </span>
            ) : showOutput ? (
              <span className="font-mono text-[11px] text-emerald-300">Exit code 0</span>
            ) : (
              <span className="font-mono text-[11px] text-white/50">Java 21</span>
            )}
          </div>

          <pre className="min-h-[140px] sm:min-h-[152px] overflow-x-auto px-4 py-4 font-mono text-xs sm:text-sm leading-relaxed text-[#F3EADB]">
            {codeLines.map((line, i) => (
              <div key={i} className="flex gap-4">
                <span className="w-4 select-none text-right text-white/30">{i + 1}</span>
                <span>
                  {highlightJavaLine(line)}
                  {i === codeLines.length - 1 && elapsedMs < 8200 && (
                    <span className="ml-0.5 inline-block h-4 w-2 animate-pulse bg-[#FF7F50] align-middle" />
                  )}
                </span>
              </div>
            ))}
          </pre>

          <div className="border-t border-white/10 bg-[#121F19] px-4 py-3 font-mono text-xs sm:text-sm">
            <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-emerald-200/70 mb-1">
              <Terminal className="h-3 w-3" /> Console Output
            </div>
            {showOutput ? (
              <div className="text-emerald-300 font-semibold">Welcome to RGMCET CSE</div>
            ) : (
              <div className="text-white/35">Waiting for execution...</div>
            )}
          </div>
        </div>

        {/* CTA */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Button
            type="button"
            onClick={handleDismiss}
            className="h-11 rounded-xl bg-[#2D493B] px-7 font-['Quicksand'] text-sm font-bold text-[#F3EADB] shadow-md transition-transform hover:scale-[1.02] hover:bg-[#243b2f]"
          >
            Enter RGMCSE Compiler
            <ArrowRight className="ml-2 h-4 w-4 text-[#FF7F50]" />
          </Button>
        </div>
      </div>

      {/* Bottom Progress Bar */}
      <div className="relative z-10 h-1 w-full bg-[#2D493B]/10">
        <div
          className="h-full bg-[#FF7F50] transition-[width] duration-100 ease-linear"
          style={{ width: `${Math.min(100, (elapsedMs / 10600) * 100)}%` }}
        />
      </div>
    </div>
  );
}
