import { useEffect, useState } from "react";
import { Play, RotateCcw, Terminal } from "lucide-react";

const HEADING_TEXT = "RGMCET CSE";
const JAVA_CODE = `public class Main {
    public static void main(String[] args) {
        System.out.println("Welcome to RGMCET CSE");
    }
}`;

const TERMINAL_LINES = [
  "$ java Main",
  "Welcome to RGMCET CSE",
  "Process finished with exit code 0",
];

function highlightJavaLine(line: string) {
  const parts = line.split(/(\b(?:public|class|static|void|String|System|out|println|main)\b|"[^"]*")/g);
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
        <span key={idx} className="text-amber-300">
          {part}
        </span>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function JavaTypewriterHero() {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [cycle, setCycle] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (reduced) {
      setElapsedMs(18000);
      return;
    }

    let lastTs = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      if (!document.hidden) {
        const delta = Math.min(100, now - lastTs);
        setElapsedMs((prev) => {
          const next = prev + delta;
          return next >= 18000 ? 0 : next;
        });
      }
      lastTs = now;
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [cycle]);

  // 0–1.2s: heading; 1.2–12s: Java typing; 12–13s: running; 13–15s: output; 15–18s: hold
  const headingChars =
    elapsedMs >= 1200
      ? HEADING_TEXT.length
      : Math.floor((elapsedMs / 1200) * HEADING_TEXT.length);
  const codeChars =
    elapsedMs < 1200
      ? 0
      : elapsedMs >= 12000
      ? JAVA_CODE.length
      : Math.floor(((elapsedMs - 1200) / 10800) * JAVA_CODE.length);

  const visibleCode = JAVA_CODE.slice(0, codeChars);
  const codeLines = visibleCode.split("\n");
  const isRunning = elapsedMs >= 12000 && elapsedMs < 13000;
  const showTerminal = elapsedMs >= 13000;
  const terminalLinesCount =
    elapsedMs < 13000
      ? 0
      : elapsedMs >= 15000
      ? TERMINAL_LINES.length
      : Math.min(TERMINAL_LINES.length, Math.floor(((elapsedMs - 13000) / 2000) * TERMINAL_LINES.length) + 1);

  return (
    <div className="rounded-xl border border-white/15 bg-[#1C2E26] text-white shadow-sm overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/10 bg-[#16251E] px-3.5 py-2">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full bg-[#FF7F50]" />
          <span className="text-xs font-bold tracking-wide text-white font-['Quicksand']">
            {HEADING_TEXT.slice(0, headingChars)}
            {elapsedMs < 1200 && <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-[#FF7F50] align-middle" />}
          </span>
          <span className="ml-2 rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-200">
            Main.java
          </span>
        </div>
        <div className="flex items-center gap-2">
          {isRunning && (
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#FF7F50]">
              <Play className="h-3 w-3 animate-pulse" /> Running...
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setElapsedMs(0);
              setCycle((c) => c + 1);
            }}
            className="inline-flex items-center gap-1 rounded border border-white/15 px-2 py-0.5 text-[10px] text-white/80 hover:bg-white/10 hover:text-white"
            aria-label="Replay Java animation"
          >
            <RotateCcw className="h-2.5 w-2.5" />
            Replay
          </button>
        </div>
      </div>

      <div className="p-3 font-mono text-xs leading-relaxed">
        <div className="space-y-0.5 min-h-[104px]">
          {codeLines.map((line, i) => (
            <div key={i} className="flex">
              <span className="w-6 shrink-0 select-none text-right pr-2.5 text-white/35">{i + 1}</span>
              <span className="whitespace-pre text-emerald-50">
                {highlightJavaLine(line)}
                {i === codeLines.length - 1 && elapsedMs >= 1200 && elapsedMs < 12000 && (
                  <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse bg-[#FF7F50] align-middle" />
                )}
              </span>
            </div>
          ))}
        </div>

        <div className="mt-2.5 rounded-md border border-white/10 bg-[#111C17] px-3 py-2 min-h-[68px]">
          <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/50 mb-1">
            <Terminal className="h-3 w-3 text-[#FF7F50]" />
            Console Output
          </div>
          {showTerminal ? (
            <div className="space-y-0.5 text-[11px]">
              {TERMINAL_LINES.slice(0, terminalLinesCount).map((t, idx) => (
                <div
                  key={idx}
                  className={
                    idx === 0
                      ? "text-white/75"
                      : idx === 1
                      ? "text-emerald-300 font-semibold"
                      : "text-white/60"
                  }
                >
                  {t}
                </div>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-white/40">
              {isRunning ? "Compiling & executing Main.java..." : "Waiting for execution..."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
