export type ClipboardViolationType =
  | "COPY_ATTEMPT"
  | "PASTE_ATTEMPT"
  | "CUT_ATTEMPT"
  | "DRAG_DROP_ATTEMPT";

export interface ClipboardMatch {
  type: ClipboardViolationType;
  description: string;
}

/**
 * Detect blocked clipboard keyboard shortcuts without interfering with normal
 * typing, Backspace, Delete, arrows, undo/redo, indentation, or IME input.
 */
export function matchBlockedClipboardShortcut(e: KeyboardEvent | React.KeyboardEvent): ClipboardMatch | null {
  if ((e as KeyboardEvent).isComposing) return null;
  const key = (e.key || "").toLowerCase();
  const ctrlOrMeta = e.ctrlKey || e.metaKey;

  if (ctrlOrMeta && !e.altKey) {
    if (key === "v") {
      return {
        type: "PASTE_ATTEMPT",
        description: e.shiftKey ? "Blocked Ctrl/Cmd+Shift+V paste attempt" : "Blocked Ctrl/Cmd+V paste attempt",
      };
    }
    if (key === "c" && !e.shiftKey) {
      return { type: "COPY_ATTEMPT", description: "Blocked Ctrl/Cmd+C copy attempt" };
    }
    if (key === "x" && !e.shiftKey) {
      return { type: "CUT_ATTEMPT", description: "Blocked Ctrl/Cmd+X cut attempt" };
    }
    if (key === "insert") {
      return { type: "COPY_ATTEMPT", description: "Blocked Ctrl+Insert copy attempt" };
    }
  }

  if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (key === "insert") {
      return { type: "PASTE_ATTEMPT", description: "Blocked Shift+Insert paste attempt" };
    }
    if (key === "delete") {
      return { type: "CUT_ATTEMPT", description: "Blocked Shift+Delete cut attempt" };
    }
  }

  return null;
}

/**
 * Detect clipboard/drop mutations in the `beforeinput` event before the DOM
 * or editor model mutates. Never blocks normal typing or IME composition.
 */
export function matchBlockedBeforeInputType(inputType: string): ClipboardMatch | null {
  switch (inputType) {
    case "insertFromPaste":
    case "insertFromPasteAsQuotation":
    case "insertFromYank":
      return { type: "PASTE_ATTEMPT", description: `Blocked clipboard insertion (${inputType})` };
    case "insertFromDrop":
      return { type: "DRAG_DROP_ATTEMPT", description: "Blocked drag-and-drop insertion" };
    case "deleteByCut":
      return { type: "CUT_ATTEMPT", description: "Blocked cut operation" };
    case "deleteByDrag":
      return { type: "DRAG_DROP_ATTEMPT", description: "Blocked drag removal" };
    default:
      return null;
  }
}

/**
 * Deduplicate overlapping browser capture-phase and Monaco events triggered
 * by the SAME single clipboard/drop action, without suppressing subsequent
 * genuine attempts.
 */
export function createClipboardDeduper(windowMs = 600) {
  let lastType: ClipboardViolationType | null = null;
  let lastAt = 0;
  return (type: ClipboardViolationType): boolean => {
    const now = Date.now();
    if (lastType === type && now - lastAt < windowMs) {
      return false;
    }
    lastType = type;
    lastAt = now;
    return true;
  };
}
