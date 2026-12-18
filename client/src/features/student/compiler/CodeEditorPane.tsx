import React, { Component, useEffect, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { ensureMonacoConfigured } from "./monacoSetup";
import { toast } from "@/components/ui/sonner";

ensureMonacoConfigured();

interface ErrorBoundaryProps {
  fallback: React.ReactNode;
  children: React.ReactNode;
}

class EditorErrorBoundary extends Component<ErrorBoundaryProps, { hasError: boolean }> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  render() {
    if (this.state.hasError) return this.props.fallback;
    return this.props.children;
  }
}

export interface CodeEditorPaneProps {
  modelPath: string;
  language: string;
  value: string;
  onChange: (next: string) => void;
  themeMode: "light" | "dark";
  fontSize: number;
  wordWrap: boolean;
  readOnly?: boolean;
  allowClipboard?: boolean;
  onRunShortcut: () => void;
  onSaveShortcut: () => void;
}

const MONACO_LANG_MAP: Record<string, string> = {
  PYTHON: "python",
  PYTHON_ML: "python",
  CPP: "cpp",
  C: "c",
  JAVA: "java",
  JAVASCRIPT: "javascript",
};

export const CodeEditorPane: React.FC<CodeEditorPaneProps> = ({
  modelPath,
  language,
  value,
  onChange,
  themeMode,
  fontSize,
  wordWrap,
  readOnly = false,
  allowClipboard = true,
  onRunShortcut,
  onSaveShortcut,
}) => {
  const [monacoMounted, setMonacoMounted] = useState(false);
  const [useFallback, setUseFallback] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<any>(null);
  const runRef = useRef(onRunShortcut);
  const saveRef = useRef(onSaveShortcut);
  const allowClipboardRef = useRef(allowClipboard);
  runRef.current = onRunShortcut;
  saveRef.current = onSaveShortcut;
  allowClipboardRef.current = allowClipboard;

  useEffect(() => {
    if (monacoMounted || useFallback) return;
    const timer = window.setTimeout(() => {
      setUseFallback(true);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [monacoMounted, useFallback]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      editorRef.current?.layout();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [monacoMounted]);

  const handleMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    setMonacoMounted(true);
    setUseFallback(false);
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.Enter, () => {
      runRef.current();
    });
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyS, () => {
      saveRef.current();
    });
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyV, () => {
      if (!allowClipboardRef.current) {
        toast.warning("External paste is restricted in this assessment.");
      } else {
        editor.trigger("keyboard", "editor.action.clipboardPasteAction", null);
      }
    });
    editor.addCommand(
      monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyMod.Shift | monacoInstance.KeyCode.KeyV,
      () => {
        if (!allowClipboardRef.current) {
          toast.warning("External paste is restricted in this assessment.");
        } else {
          editor.trigger("keyboard", "editor.action.clipboardPasteAction", null);
        }
      }
    );
    editor.onDidPaste(() => {
      if (!allowClipboardRef.current) {
        editor.trigger("guard", "undo", null);
        toast.warning("External paste is restricted in this assessment.");
      }
    });
  };

  const lines = value.split("\n");
  const fallbackEditor = (
    <div className="flex h-full w-full overflow-hidden font-mono text-sm">
      <div
        aria-hidden="true"
        className="select-none border-r px-3 py-3 text-right leading-6 opacity-60"
        style={{
          borderColor: themeMode === "dark" ? "#333333" : "#E2DED3",
          backgroundColor: themeMode === "dark" ? "#141414" : "#F7F6F3",
          color: themeMode === "dark" ? "#A3A3A3" : "#857671",
          fontSize,
          minWidth: "3rem",
        }}
      >
        {lines.map((_, i) => (
          <div key={i}>{i + 1}</div>
        ))}
      </div>
      <textarea
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
        onCopy={(e) => {
          if (!allowClipboard) e.preventDefault();
        }}
        onPaste={(e) => {
          if (!allowClipboard) e.preventDefault();
        }}
        onCut={(e) => {
          if (!allowClipboard) e.preventDefault();
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            runRef.current();
            return;
          }
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            saveRef.current();
            return;
          }
          if (e.key === "Tab") {
            e.preventDefault();
            const el = e.currentTarget;
            const start = el.selectionStart;
            const end = el.selectionEnd;
            const next = value.slice(0, start) + "    " + value.slice(end);
            onChange(next);
            requestAnimationFrame(() => {
              el.selectionStart = el.selectionEnd = start + 4;
            });
          }
        }}
        spellCheck={false}
        aria-label="Fallback code editor"
        className="h-full w-full flex-1 resize-none border-0 p-3 leading-6 outline-none"
        style={{
          backgroundColor: themeMode === "dark" ? "#1C1C1C" : "#FFFFFF",
          color: themeMode === "dark" ? "#F5F5F5" : "#292524",
          fontSize,
          whiteSpace: wordWrap ? "pre-wrap" : "pre",
          overflowWrap: wordWrap ? "break-word" : "normal",
        }}
      />
    </div>
  );

  if (useFallback) {
    return fallbackEditor;
  }

  return (
    <EditorErrorBoundary fallback={fallbackEditor}>
      <div
        ref={containerRef}
        className="relative h-full w-full"
        onDrop={(e) => {
          if (!allowClipboard) {
            e.preventDefault();
            toast.warning("Drag-and-drop is restricted in this assessment.");
          }
        }}
        onContextMenu={(e) => {
          if (!allowClipboard) e.preventDefault();
        }}
      >
        <Editor
          height="100%"
          path={modelPath}
          saveViewState={false}
          language={MONACO_LANG_MAP[language] || "python"}
          value={value}
          onChange={(v) => onChange(v ?? "")}
          onMount={handleMount}
          theme={themeMode === "dark" ? "cynex-dark" : "cynex-light"}
          loading={fallbackEditor}
          options={{
            fontSize,
            minimap: { enabled: false },
            scrollBeyondLastLine: false,
            automaticLayout: true,
            tabSize: 4,
            wordWrap: wordWrap ? "on" : "off",
            lineNumbers: "on",
            folding: true,
            matchBrackets: "always",
            autoIndent: "full",
            readOnly,
            padding: { top: 10, bottom: 10 },
            stickyScroll: { enabled: false },
            glyphMargin: false,
            overviewRulerBorder: false,
            hideCursorInOverviewRuler: true,
            lightbulb: { enabled: "off" as any },
          }}
        />
      </div>
    </EditorErrorBoundary>
  );
};
