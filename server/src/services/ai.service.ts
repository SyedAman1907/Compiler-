import crypto from "crypto";
import { env } from "../config/env";
import { logger } from "../lib/logger";
import { ApiError } from "../middleware/error";

export interface AIProvider {
  name: "gemini" | "groq" | "none";
  isConfigured(): boolean;
  generateProblem(prompt: string): Promise<any>;
  reviewCode(code: string, language: string, problemDescription: string): Promise<any>;
  coachPerformance(userStats: any): Promise<any>;
  explainConcept(question: string, code?: string, language?: string): Promise<any>;
}

// Bounded in-memory cache + in-flight deduplication to prevent duplicate AI calls
const MAX_CACHE_ITEMS = 200;
const CACHE_TTL_MS = 15 * 60 * 1000;
const responseCache = new Map<string, { value: any; expiresAt: number }>();
const inflightRequests = new Map<string, Promise<any>>();

function makeCacheKey(task: string, payload: unknown): string {
  return crypto.createHash("sha256").update(`${task}:${JSON.stringify(payload)}`).digest("hex");
}

async function withAiCache<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const cached = responseCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value as T;
  }
  if (cached) responseCache.delete(key);

  const pending = inflightRequests.get(key);
  if (pending) return pending as Promise<T>;

  const promise = fn()
    .then((val) => {
      if (responseCache.size >= MAX_CACHE_ITEMS) {
        const oldestKey = responseCache.keys().next().value;
        if (oldestKey) responseCache.delete(oldestKey);
      }
      responseCache.set(key, { value: val, expiresAt: Date.now() + CACHE_TTL_MS });
      return val;
    })
    .finally(() => {
      inflightRequests.delete(key);
    });

  inflightRequests.set(key, promise);
  return promise;
}

function stripPii(stats: Record<string, any>): Record<string, any> {
  if (!stats || typeof stats !== "object") return {};
  const {
    email: _e,
    mobileNumber: _m,
    registrationNumber: _r,
    fullName: _n,
    dobHash: _d,
    passwordHash: _p,
    ...safe
  } = stats;
  return safe;
}

function parseJsonOrFallback(text: string, fallback: Record<string, any>) {
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(text.slice(start, end + 1));
    }
  } catch {
    // fall through
  }
  return fallback;
}

class NoneProvider implements AIProvider {
  name: "none" = "none";
  isConfigured() { return false; }
  async generateProblem() {
    throw new Error("AI not configured. Set GEMINI_API_KEY or GROQ_API_KEY to enable AI features.");
  }
  async reviewCode() {
    throw new Error("AI not configured. Set GEMINI_API_KEY or GROQ_API_KEY to enable AI features.");
  }
  async coachPerformance() {
    throw new Error("AI not configured. Set GEMINI_API_KEY or GROQ_API_KEY to enable AI features.");
  }
  async explainConcept() {
    throw new Error("AI not configured. Set GEMINI_API_KEY or GROQ_API_KEY to enable AI features.");
  }
}

function geminiProvider(): AIProvider {
  const apiKey = env.GEMINI_API_KEY;
  const models = ["gemini-3.5-flash-lite", "gemini-3.8-flash"];

  async function callGemini(prompt: string, maxOutputTokens: number): Promise<string> {
    let lastErr = "Gemini API unavailable";
    for (const model of models) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.5, maxOutputTokens },
          }),
        });
        if (res.ok) {
          const json: any = await res.json();
          return json?.candidates?.[0]?.content?.parts?.[0]?.text || "";
        }
        const text = await res.text().catch(() => "");
        lastErr = `Gemini ${model} (${res.status}): ${text.slice(0, 150)}`;
      } catch (e: any) {
        lastErr = e?.message || lastErr;
      }
    }
    // Optional fallback to Groq if configured
    if (env.GROQ_API_KEY) {
      const groq = groqProvider();
      const res = await groq.explainConcept(prompt);
      return res.explanation || "";
    }
    throw new ApiError(`AI service temporarily unavailable. ${lastErr}`, 503);
  }

  return {
    name: "gemini",
    isConfigured: () => Boolean(apiKey),
    async generateProblem(prompt: string) {
      const text = await callGemini(prompt.slice(0, 1500), 1536);
      return parseJsonOrFallback(text, {
        provider: "gemini",
        draft: { title: "AI Generated Problem", description: text, difficulty: "MEDIUM" },
      });
    },
    async reviewCode(code: string, language: string, problemDescription: string) {
      const prompt = `Review (${language}): ${problemDescription.slice(0, 500)}\nCode:\n${code.slice(0, 3000)}\nReturn JSON: {review, issues, suggestions, score}.`;
      const text = await callGemini(prompt, 1024);
      return parseJsonOrFallback(text, { provider: "gemini", review: text });
    },
    async coachPerformance(userStats: any) {
      const safe = stripPii(userStats);
      const prompt = `Analyze anonymous coding stats:\n${JSON.stringify(safe)}\nReturn JSON: {strengths, weaknesses, recommendations}.`;
      const text = await callGemini(prompt, 768);
      return parseJsonOrFallback(text, { provider: "gemini", coaching: text });
    },
    async explainConcept(question: string, code?: string, language?: string) {
      const snippet = code ? `\nCode (${language || "text"}):\n${code.slice(0, 1500)}` : "";
      const prompt = `Concise programming tutor answer (no full contest solution spoilers):\n${question.slice(0, 500)}${snippet}`;
      const text = await callGemini(prompt, 512);
      return { provider: "gemini", explanation: text };
    },
  };
}

function groqProvider(): AIProvider {
  const apiKey = env.GROQ_API_KEY;
  const baseUrl = "https://api.groq.com/openai/v1/chat/completions";

  async function callGroq(prompt: string, maxTokens: number): Promise<string> {
    const res = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.5,
        max_tokens: maxTokens,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Groq API error (${res.status}): ${text.slice(0, 200)}`);
    }
    const json: any = await res.json();
    return json?.choices?.[0]?.message?.content || "";
  }

  return {
    name: "groq",
    isConfigured: () => Boolean(apiKey),
    async generateProblem(prompt: string) {
      const text = await callGroq(prompt.slice(0, 1500), 1536);
      return parseJsonOrFallback(text, {
        provider: "groq",
        draft: { title: "AI Generated Problem", description: text, difficulty: "MEDIUM" },
      });
    },
    async reviewCode(code: string, language: string, problemDescription: string) {
      const prompt = `Review (${language}): ${problemDescription.slice(0, 500)}\nCode:\n${code.slice(0, 3000)}\nReturn JSON: {review, issues, suggestions, score}.`;
      const text = await callGroq(prompt, 1024);
      return parseJsonOrFallback(text, { provider: "groq", review: text });
    },
    async coachPerformance(userStats: any) {
      const safe = stripPii(userStats);
      const prompt = `Analyze anonymous coding stats:\n${JSON.stringify(safe)}\nReturn JSON: {strengths, weaknesses, recommendations}.`;
      const text = await callGroq(prompt, 768);
      return parseJsonOrFallback(text, { provider: "groq", coaching: text });
    },
    async explainConcept(question: string, code?: string, language?: string) {
      const snippet = code ? `\nCode (${language || "text"}):\n${code.slice(0, 1500)}` : "";
      const prompt = `Concise programming tutor answer:\n${question.slice(0, 500)}${snippet}`;
      const text = await callGroq(prompt, 512);
      return { provider: "groq", explanation: text };
    },
  };
}

let provider: AIProvider = new NoneProvider();

export function configureAI() {
  if (env.GEMINI_API_KEY) {
    provider = geminiProvider();
  } else if (env.GROQ_API_KEY) {
    provider = groqProvider();
  } else {
    provider = new NoneProvider();
  }
  logger.info(`[AI] Provider: ${provider.name} (configured: ${provider.isConfigured()})`);
}

export const ai = {
  getProvider: () => provider,
  generateProblem: (prompt: string) =>
    withAiCache(makeCacheKey("gen", prompt), () => provider.generateProblem(prompt)),
  reviewCode: (code: string, language: string, problemDescription: string) =>
    withAiCache(makeCacheKey("rev", { code, language, problemDescription }), () =>
      provider.reviewCode(code, language, problemDescription)
    ),
  coachPerformance: (userStats: any) =>
    withAiCache(makeCacheKey("coach", stripPii(userStats)), () =>
      provider.coachPerformance(userStats)
    ),
  explainConcept: (question: string, code?: string, language?: string) =>
    withAiCache(makeCacheKey("exp", { question, code, language }), () =>
      provider.explainConcept(question, code, language)
    ),
  isConfigured: () => provider.isConfigured(),
};

configureAI();
