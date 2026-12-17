import React from "react";

export interface ExecutionHistoryEntry {
  id: string;
  timestamp: string;
  language: string;
  status: string;
  executionTimeMs?: number;
  stdoutPreview?: string;
  stdinPreview?: string;
}

export const ExecutionHistoryPanel: React.FC<{
  entries: ExecutionHistoryEntry[];
  themeMode: "light" | "dark";
}> = ({ entries, themeMode }) => {
  const border = themeMode === "dark" ? "#333333" : "#E2DED3";
  const surface = themeMode === "dark" ? "#242424" : "#F0EFEB";
  const muted = themeMode === "dark" ? "#A3A3A3" : "#857671";

  if (entries.length === 0) {
    return (
      <p className="text-xs" style={{ color: muted }}>
        No executions recorded in this session yet. Run code to populate execution history.
      </p>
    );
  }

  return (
    <div className="space-y-2">
      {entries.map((item) => (
        <div
          key={item.id}
          className="rounded border p-2.5 text-xs"
          style={{ borderColor: border, backgroundColor: surface }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono font-semibold">{item.language}</span>
            <span
              className="font-medium"
              style={{
                color:
                  item.status === "Completed" || item.status === "ACCEPTED"
                    ? "#15803D"
                    : item.status.includes("Error") || item.status.includes("Exceeded")
                    ? "#DC2626"
                    : "#FF6D24",
              }}
            >
              {item.status}
            </span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px]" style={{ color: muted }}>
            <span>{new Date(item.timestamp).toLocaleTimeString()}</span>
            {typeof item.executionTimeMs === "number" && <span>{item.executionTimeMs} ms</span>}
          </div>
          {item.stdinPreview !== undefined && (
            <div className="mt-1 truncate font-mono text-[10px]" style={{ color: muted }}>
              stdin: {item.stdinPreview ? JSON.stringify(item.stdinPreview) : "(empty)"}
            </div>
          )}
          {item.stdoutPreview && (
            <pre className="mt-1.5 truncate font-mono text-[11px] opacity-85">
              {item.stdoutPreview}
            </pre>
          )}
        </div>
      ))}
    </div>
  );
};
