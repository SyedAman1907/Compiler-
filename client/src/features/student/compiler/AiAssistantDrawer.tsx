import React, { useState } from "react";
import { Bot, Check, Copy, Send, Sparkles, X } from "lucide-react";
import { api } from "@/services/api";

interface AiMessage {
  role: "user" | "assistant";
  text: string;
}

const AI_QUICK_ACTIONS = [
  { label: "Explain Code", prompt: "Explain what this code does concisely." },
  { label: "Find Bug", prompt: "Identify any bugs or edge cases in this code." },
  { label: "Time Complexity", prompt: "Analyze the time and space complexity concisely." },
  { label: "Explain Error", prompt: "Explain why this code produced an error and how to fix it." },
];

interface AiAssistantDrawerProps {
  language: string;
  code: string;
  errorContext: string;
  themeMode: "light" | "dark";
  onClose: () => void;
}

export const AiAssistantDrawer: React.FC<AiAssistantDrawerProps> = ({
  language,
  code,
  errorContext,
  themeMode,
  onClose,
}) => {
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  const border = themeMode === "dark" ? "#333333" : "#E2DED3";
  const surface = themeMode === "dark" ? "#242424" : "#F0EFEB";
  const bg = themeMode === "dark" ? "#1C1C1C" : "#FFFFFF";
  const text = themeMode === "dark" ? "#F5F5F5" : "#292524";
  const muted = themeMode === "dark" ? "#A3A3A3" : "#857671";

  async function sendPrompt(promptText: string) {
    if (!promptText.trim() || loading) return;
    setMessages((prev) => [...prev.slice(-6), { role: "user", text: promptText.trim() }]);
    setInput("");
    setLoading(true);
    try {
      const fullQuestion = errorContext
        ? `${promptText.trim()}\n\nExecution error:\n${errorContext.slice(0, 600)}`
        : promptText.trim();
      const res = await api.post("/ai/explain", {
        question: fullQuestion,
        code,
        language: language === "PYTHON_ML" ? "PYTHON" : language,
      });
      const reply = res.data?.data?.explanation || res.data?.data?.review || "No explanation returned.";
      setMessages((prev) => [...prev, { role: "assistant", text: String(reply) }]);
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.response?.data?.error || "AI assistant is temporarily unavailable.";
      setMessages((prev) => [...prev, { role: "assistant", text: `Error: ${msg}` }]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className="flex h-full flex-col border-l"
      style={{ borderColor: border, backgroundColor: bg, color: text }}
    >
      <div
        className="flex items-center justify-between border-b px-3 py-2"
        style={{ borderColor: border, backgroundColor: surface }}
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold">
          <Bot className="h-3.5 w-3.5 text-[#FF6D24]" />
          AI Coding Tutor
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 hover:opacity-80"
          aria-label="Close AI Assistant"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 border-b p-2" style={{ borderColor: border }}>
        {AI_QUICK_ACTIONS.map((qa) => (
          <button
            key={qa.label}
            type="button"
            disabled={loading}
            onClick={() => void sendPrompt(qa.prompt)}
            className="inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-medium transition hover:border-[#FF6D24]"
            style={{ borderColor: border, backgroundColor: surface }}
          >
            <Sparkles className="h-2.5 w-2.5 text-[#FF6D24]" />
            {qa.label}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
        {messages.length === 0 ? (
          <p style={{ color: muted }}>
            Ask a question about your {language} code or use a quick action above.
          </p>
        ) : (
          messages.map((m, i) => (
            <div
              key={i}
              className="rounded border p-2.5"
              style={{
                borderColor: border,
                backgroundColor: m.role === "user" ? surface : bg,
              }}
            >
              <div className="mb-1 flex items-center justify-between text-[10px] uppercase tracking-wider" style={{ color: muted }}>
                <span>{m.role === "user" ? "You" : "AI Assistant"}</span>
                {m.role === "assistant" && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(m.text);
                      setCopiedIdx(i);
                      window.setTimeout(() => setCopiedIdx(null), 1200);
                    }}
                    className="inline-flex items-center gap-1 hover:text-[#FF6D24]"
                  >
                    {copiedIdx === i ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  </button>
                )}
              </div>
              <pre className="whitespace-pre-wrap font-sans leading-relaxed">{m.text}</pre>
            </div>
          ))
        )}
        {loading && <p className="text-[11px]" style={{ color: muted }}>Analyzing code...</p>}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendPrompt(input);
        }}
        className="flex items-center gap-1.5 border-t p-2"
        style={{ borderColor: border }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about your code..."
          className="flex-1 rounded border bg-transparent px-2.5 py-1.5 text-xs outline-none focus:border-[#FF6D24]"
          style={{ borderColor: border }}
        />
        <button
          type="submit"
          disabled={loading || !input.trim()}
          className="inline-flex items-center justify-center rounded bg-[#FF6D24] px-2.5 py-1.5 text-white disabled:opacity-50"
          aria-label="Send AI prompt"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </form>
    </div>
  );
};
