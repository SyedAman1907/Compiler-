import * as monaco from "monaco-editor";
import { loader } from "@monaco-editor/react";
import editorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";
import tsWorker from "monaco-editor/esm/vs/language/typescript/ts.worker?worker";

let initialized = false;

export function ensureMonacoConfigured(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  (window as any).MonacoEnvironment = {
    getWorker(_moduleId: string, label: string) {
      if (label === "typescript" || label === "javascript") {
        return new tsWorker();
      }
      return new editorWorker();
    },
  };

  loader.config({ monaco });

  monaco.editor.defineTheme("cynex-light", {
    base: "vs",
    inherit: true,
    rules: [
      { token: "comment", foreground: "857671", fontStyle: "italic" },
      { token: "keyword", foreground: "C2410C", fontStyle: "bold" },
      { token: "string", foreground: "15803D" },
      { token: "number", foreground: "B45309" },
    ],
    colors: {
      "editor.background": "#FFFFFF",
      "editor.foreground": "#292524",
      "editor.lineHighlightBackground": "#F7F6F3",
      "editorLineNumber.foreground": "#857671",
      "editorLineNumber.activeForeground": "#292524",
      "editorCursor.foreground": "#FF6D24",
      "editor.selectionBackground": "#FF6D2428",
      "editorGutter.background": "#F7F6F3",
      "editorWidget.background": "#F0EFEB",
      "editorWidget.border": "#E2DED3",
    },
  });

  monaco.editor.defineTheme("cynex-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "A3A3A3", fontStyle: "italic" },
      { token: "keyword", foreground: "FF6D24", fontStyle: "bold" },
      { token: "string", foreground: "4ADE80" },
      { token: "number", foreground: "FBBF24" },
    ],
    colors: {
      "editor.background": "#1C1C1C",
      "editor.foreground": "#F5F5F5",
      "editor.lineHighlightBackground": "#242424",
      "editorLineNumber.foreground": "#737373",
      "editorLineNumber.activeForeground": "#F5F5F5",
      "editorCursor.foreground": "#FF6D24",
      "editor.selectionBackground": "#FF6D2438",
      "editorGutter.background": "#141414",
      "editorWidget.background": "#242424",
      "editorWidget.border": "#333333",
    },
  });
}
