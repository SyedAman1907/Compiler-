import React, { Component, useCallback, useEffect, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import { ensureMonacoConfigured } from "./monacoSetup";
import { toast } from "@/components/ui/sonner";
import { toMonacoLanguage } from "@/lib/compilerLanguages";
import {
  createClipboardDeduper,
  matchBlockedBeforeInputType,
  matchBlockedClipboardShortcut,
  type ClipboardViolationType,
} from "./clipboardGuard";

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
  onClipboardViolation?: (type: ClipboardViolationType, description: string) => void;
  onRunShortcut: () => void;
  onSaveShortcut: () => void;
}

export const CodeEditorPane: React.FC<CodeEditorPaneProps> = ({
  modelPath,
  language,
  value,
  onChange,
  themeMode,
  fontSize,
  wordWrap,
  readOnly = false,
  allowClipboard = false,
  onClipboardViolation,
  onRunShortcut,
  onSaveShortcut,
}) => {
  const [monacoMounted, setMonacoMounted] = useState(false);
  const [useFallback, setUseFallback] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const fallbackRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<any>(null);
  const runRef = useRef(onRunShortcut);
  const saveRef = useRef(onSaveShortcut);
  const allowClipboardRef = useRef(allowClipboard);
  const onViolationRef = useRef(onClipboardViolation);
  const shouldEmitRef = useRef(createClipboardDeduper(600));
  const revertingPasteRef = useRef(false);

  runRef.current = onRunShortcut;
  saveRef.current = onSaveShortcut;
  allowClipboardRef.current = allowClipboard;
  onViolationRef.current = onClipboardViolation;

  const reportBlocked = useCallback((type: ClipboardViolationType, description: string) => {
    if (!shouldEmitRef.current(type)) return;
    const label =
      type === "COPY_ATTEMPT"
        ? "Copy is blocked in the protected editor."
        : type === "CUT_ATTEMPT"
        ? "Cut is blocked in the protected editor."
        : type === "DRAG_DROP_ATTEMPT"
        ? "Drag-and-drop is blocked in the protected editor."
        : "Paste is blocked in the protected editor.";
    toast.warning(label);
    onViolationRef.current?.(type, description);
  }, []);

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

  // Capture-phase DOM protection on the editor container intercepts browser
  // clipboard events, shortcuts, beforeinput, drag/drop, middle-click paste,
  // and context menu BEFORE Monaco or textarea handlers can mutate content.
  useEffect(() => {
    const el = useFallback ? fallbackRef.current : containerRef.current;
    if (!el) return;

    const onKeyDownCapture = (e: KeyboardEvent) => {
      if (allowClipboardRef.current) return;
      const match = matchBlockedClipboardShortcut(e);
      if (!match) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      reportBlocked(match.type, match.description);
    };

    const onPasteCapture = (e: ClipboardEvent) => {
      if (allowClipboardRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      reportBlocked("PASTE_ATTEMPT", "Blocked clipboard paste event");
    };

    const onCopyCapture = (e: ClipboardEvent) => {
      if (allowClipboardRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      reportBlocked("COPY_ATTEMPT", "Blocked clipboard copy event");
    };

    const onCutCapture = (e: ClipboardEvent) => {
      if (allowClipboardRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      reportBlocked("CUT_ATTEMPT", "Blocked clipboard cut event");
    };

    const onBeforeInputCapture = (e: Event) => {
      if (allowClipboardRef.current) return;
      const inputType = String((e as InputEvent).inputType || "");
      const match = matchBlockedBeforeInputType(inputType);
      if (!match) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      reportBlocked(match.type, match.description);
    };

    const onDragOverCapture = (e: DragEvent) => {
      if (allowClipboardRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
    };

    const onDropCapture = (e: DragEvent) => {
      if (allowClipboardRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      const hasFiles = Boolean(e.dataTransfer?.files && e.dataTransfer.files.length > 0);
      reportBlocked(
        "DRAG_DROP_ATTEMPT",
        hasFiles ? "Blocked file drag-and-drop into editor" : "Blocked text drag-and-drop into editor"
      );
    };

    const onDragStartCapture = (e: DragEvent) => {
      if (allowClipboardRef.current) return;
      e.preventDefault();
      e.stopPropagation();
    };

    const onAuxClickCapture = (e: MouseEvent) => {
      if (allowClipboardRef.current || e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation?.();
      reportBlocked("PASTE_ATTEMPT", "Blocked middle-click paste attempt");
    };

    const onContextMenuCapture = (e: MouseEvent) => {
      if (allowClipboardRef.current) return;
      e.preventDefault();
      e.stopPropagation();
    };

    el.addEventListener("keydown", onKeyDownCapture, true);
    el.addEventListener("paste", onPasteCapture, true);
    el.addEventListener("copy", onCopyCapture, true);
    el.addEventListener("cut", onCutCapture, true);
    el.addEventListener("beforeinput", onBeforeInputCapture, true);
    el.addEventListener("dragstart", onDragStartCapture, true);
    el.addEventListener("dragover", onDragOverCapture, true);
    el.addEventListener("drop", onDropCapture, true);
    el.addEventListener("auxclick", onAuxClickCapture, true);
    el.addEventListener("mousedown", onAuxClickCapture, true);
    el.addEventListener("contextmenu", onContextMenuCapture, true);

    return () => {
      el.removeEventListener("keydown", onKeyDownCapture, true);
      el.removeEventListener("paste", onPasteCapture, true);
      el.removeEventListener("copy", onCopyCapture, true);
      el.removeEventListener("cut", onCutCapture, true);
      el.removeEventListener("beforeinput", onBeforeInputCapture, true);
      el.removeEventListener("dragstart", onDragStartCapture, true);
      el.removeEventListener("dragover", onDragOverCapture, true);
      el.removeEventListener("drop", onDropCapture, true);
      el.removeEventListener("auxclick", onAuxClickCapture, true);
      el.removeEventListener("mousedown", onAuxClickCapture, true);
      el.removeEventListener("contextmenu", onContextMenuCapture, true);
    };
  }, [monacoMounted, useFallback, reportBlocked]);

  const handleMount: OnMount = (editor, monacoInstance) => {
    editorRef.current = editor;
    setMonacoMounted(true);
    setUseFallback(false);

    // Run & Save shortcuts always work
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.Enter, () => {
      runRef.current();
    });
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyS, () => {
      saveRef.current();
    });

    // Block all Monaco keyboard clipboard commands
    const blockPaste = () => {
      if (!allowClipboardRef.current) {
        reportBlocked("PASTE_ATTEMPT", "Blocked Monaco paste command");
      } else {
        editor.trigger("keyboard", "editor.action.clipboardPasteAction", null);
      }
    };
    const blockCopy = () => {
      if (!allowClipboardRef.current) {
        reportBlocked("COPY_ATTEMPT", "Blocked Monaco copy command");
      } else {
        editor.trigger("keyboard", "editor.action.clipboardCopyAction", null);
      }
    };
    const blockCut = () => {
      if (!allowClipboardRef.current) {
        reportBlocked("CUT_ATTEMPT", "Blocked Monaco cut command");
      } else {
        editor.trigger("keyboard", "editor.action.clipboardCutAction", null);
      }
    };

    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyV, blockPaste);
    editor.addCommand(
      monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyMod.Shift | monacoInstance.KeyCode.KeyV,
      blockPaste
    );
    editor.addCommand(monacoInstance.KeyMod.Shift | monacoInstance.KeyCode.Insert, blockPaste);
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyC, blockCopy);
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.Insert, blockCopy);
    editor.addCommand(monacoInstance.KeyMod.CtrlCmd | monacoInstance.KeyCode.KeyX, blockCut);
    editor.addCommand(monacoInstance.KeyMod.Shift | monacoInstance.KeyCode.Delete, blockCut);

    // Override built-in Monaco clipboard actions directly so command palette /
    // programmatic triggers cannot bypass keybinding interception.
    const originalTrigger = editor.trigger.bind(editor);
    editor.trigger = (source: any, handlerId: string, payload: any) => {
      if (!allowClipboardRef.current && source !== "clipboard-guard") {
        if (handlerId === "editor.action.clipboardPasteAction") {
          reportBlocked("PASTE_ATTEMPT", "Blocked Monaco clipboard paste action");
          return;
        }
        if (
          handlerId === "editor.action.clipboardCopyAction" ||
          handlerId === "editor.action.clipboardCopyWithSyntaxHighlightingAction"
        ) {
          reportBlocked("COPY_ATTEMPT", "Blocked Monaco clipboard copy action");
          return;
        }
        if (handlerId === "editor.action.clipboardCutAction") {
          reportBlocked("CUT_ATTEMPT", "Blocked Monaco clipboard cut action");
          return;
        }
      }
      return originalTrigger(source, handlerId, payload);
    };

    // Safely revert ONLY the unauthorized pasted range if any paste bypasses
    // pre-mutation guards — preserves all legitimate student code.
    editor.onDidPaste((ev: any) => {
      if (allowClipboardRef.current || revertingPasteRef.current) return;
      const model = editor.getModel();
      if (model && ev?.range) {
        revertingPasteRef.current = true;
        try {
          editor.executeEdits("clipboard-guard", [{ range: ev.range, text: "" }]);
        } finally {
          revertingPasteRef.current = false;
        }
      }
      reportBlocked("PASTE_ATTEMPT", "Blocked unauthorized paste into editor");
    });
  };

  const monacoLang = toMonacoLanguage(language);
  const lines = value.split("\n");
  const fallbackEditor = (
    <div ref={fallbackRef} className="flex h-full w-full overflow-hidden font-mono text-sm">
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
        onKeyDown={(e) => {
          if (!allowClipboard) {
            const match = matchBlockedClipboardShortcut(e);
            if (match) {
              e.preventDefault();
              e.stopPropagation();
              reportBlocked(match.type, match.description);
              return;
            }
          }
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
      <div ref={containerRef} className="relative h-full w-full">
        <Editor
          height="100%"
          path={modelPath}
          saveViewState={false}
          language={monacoLang}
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
            contextmenu: allowClipboard,
            dragAndDrop: allowClipboard,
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
