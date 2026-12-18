import React, { useState } from "react";
import { ChevronLeft, ChevronRight, Download, Maximize2, RotateCcw, X, ZoomIn, ZoomOut } from "lucide-react";

export interface ArtifactItem {
  filename: string;
  mimeType: string;
  base64: string;
}

interface FullscreenArtifactModalProps {
  open: boolean;
  mode: "graph" | "text";
  title: string;
  textContent?: string;
  artifacts?: ArtifactItem[];
  initialIndex?: number;
  allowDownload?: boolean;
  themeMode: "light" | "dark";
  onClose: () => void;
}

export const FullscreenArtifactModal: React.FC<FullscreenArtifactModalProps> = ({
  open,
  mode,
  title,
  textContent = "",
  artifacts = [],
  initialIndex = 0,
  allowDownload = true,
  themeMode,
  onClose,
}) => {
  const [idx, setIdx] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);

  if (!open) return null;

  const bg = themeMode === "dark" ? "#141414" : "#F7F6F3";
  const surface = themeMode === "dark" ? "#242424" : "#F0EFEB";
  const border = themeMode === "dark" ? "#333333" : "#E2DED3";
  const text = themeMode === "dark" ? "#F5F5F5" : "#292524";

  const currentArt = artifacts[idx] || artifacts[0];

  function handleDownload() {
    if (!allowDownload) return;
    if (mode === "graph" && currentArt) {
      const a = document.createElement("a");
      a.href = `data:${currentArt.mimeType || "image/png"};base64,${currentArt.base64}`;
      a.download = currentArt.filename || `graph-${idx + 1}.png`;
      a.click();
    } else if (mode === "text") {
      const blob = new Blob([textContent], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "console-output.txt";
      a.click();
      URL.revokeObjectURL(url);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col"
      style={{ backgroundColor: bg, color: text }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 text-xs"
        style={{ borderColor: border, backgroundColor: surface }}
      >
        <div className="flex items-center gap-2 font-semibold">
          <Maximize2 className="h-4 w-4 text-[#FF6D24]" />
          <span>{title}</span>
          {mode === "graph" && artifacts.length > 1 && (
            <span className="opacity-70">
              ({idx + 1} / {artifacts.length})
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          {mode === "graph" && (
            <>
              {artifacts.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => setIdx((i) => (i - 1 + artifacts.length) % artifacts.length)}
                    className="rounded border p-1.5 hover:border-[#FF6D24]"
                    style={{ borderColor: border }}
                    aria-label="Previous graph"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIdx((i) => (i + 1) % artifacts.length)}
                    className="rounded border p-1.5 hover:border-[#FF6D24]"
                    style={{ borderColor: border }}
                    aria-label="Next graph"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.4, Number((z - 0.2).toFixed(2))))}
                className="rounded border p-1.5 hover:border-[#FF6D24]"
                style={{ borderColor: border }}
                aria-label="Zoom out"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="px-1.5 font-mono">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.2).toFixed(2))))}
                className="rounded border p-1.5 hover:border-[#FF6D24]"
                style={{ borderColor: border }}
                aria-label="Zoom in"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setZoom(1)}
                className="rounded border px-2 py-1 hover:border-[#FF6D24]"
                style={{ borderColor: border }}
              >
                <RotateCcw className="inline h-3 w-3 mr-1" />
                Reset
              </button>
            </>
          )}
          {allowDownload && (
            <button
              type="button"
              onClick={handleDownload}
              className="rounded border px-2.5 py-1 font-medium hover:border-[#FF6D24]"
              style={{ borderColor: border }}
            >
              <Download className="inline h-3.5 w-3.5 mr-1" />
              Download
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded bg-[#FF6D24] px-2.5 py-1 font-semibold text-white"
          >
            <X className="inline h-3.5 w-3.5 mr-1" />
            Close
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
        {mode === "graph" && currentArt ? (
          <div className="rounded border bg-white p-3 shadow-sm" style={{ borderColor: border }}>
            <img
              src={`data:${currentArt.mimeType || "image/png"};base64,${currentArt.base64}`}
              alt={currentArt.filename || "Visualization"}
              loading="lazy"
              decoding="async"
              style={{ transform: `scale(${zoom})`, transformOrigin: "center center" }}
              className="max-h-[82vh] max-w-full object-contain transition-transform"
            />
          </div>
        ) : (
          <pre
            className="h-full w-full overflow-auto rounded border p-4 font-mono text-xs leading-relaxed whitespace-pre-wrap"
            style={{ borderColor: border, backgroundColor: surface }}
          >
            {textContent || "No output available."}
          </pre>
        )}
      </div>
    </div>
  );
};
