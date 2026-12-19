import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

interface InteractiveTerminalProps {
  outputText: string;
  interactiveActive: boolean;
  themeMode: "dark" | "light";
  onSendData: (data: string) => void;
  onResize?: (cols: number, rows: number) => void;
}

export function InteractiveTerminal({
  outputText,
  interactiveActive,
  themeMode,
  onSendData,
  onResize,
}: InteractiveTerminalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const writtenLenRef = useRef<number>(0);
  const onSendDataRef = useRef(onSendData);
  const interactiveActiveRef = useRef(interactiveActive);

  onSendDataRef.current = onSendData;
  interactiveActiveRef.current = interactiveActive;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const term = new Terminal({
      cursorBlink: true,
      convertEol: true,
      fontFamily: "JetBrains Mono, Consolas, 'Courier New', monospace",
      fontSize: 13,
      scrollback: 2000,
      theme:
        themeMode === "dark"
          ? { background: "#0F0F12", foreground: "#F5F5F7", cursor: "#FF6D24" }
          : { background: "#FFFFFF", foreground: "#1E1E24", cursor: "#FF6D24" },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(el);
    try {
      fitAddon.fit();
    } catch {}

    const sub = term.onData((data) => {
      if (!interactiveActiveRef.current) return;
      onSendDataRef.current(data);
    });

    const ro = new ResizeObserver(() => {
      try {
        fitAddon.fit();
        onResize?.(term.cols, term.rows);
      } catch {}
    });
    ro.observe(el);

    termRef.current = term;
    fitRef.current = fitAddon;
    writtenLenRef.current = 0;

    return () => {
      ro.disconnect();
      sub.dispose();
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
      writtenLenRef.current = 0;
    };
  }, [themeMode]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) return;
    if (!outputText) {
      term.clear();
      writtenLenRef.current = 0;
      return;
    }
    if (outputText.length < writtenLenRef.current) {
      term.reset();
      writtenLenRef.current = 0;
    }
    const delta = outputText.slice(writtenLenRef.current);
    if (delta) {
      term.write(delta);
      writtenLenRef.current = outputText.length;
    }
  }, [outputText]);

  return (
    <div
      ref={containerRef}
      className="h-full w-full min-h-[140px] overflow-hidden rounded"
      aria-label="Interactive compiler terminal"
    />
  );
}
