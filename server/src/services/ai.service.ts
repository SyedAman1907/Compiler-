import { env } from "../config/env";
import { logger } from "../lib/logger";

export interface AIProvider {
  name: "gemini" | "groq" | "none";
  isConfigured(): boolean;
  generateProblem(prompt: string): Promise<any>;
  reviewCode(code: string, language: string, problemDescription: string): Promise<any>;
  coachPerformance(userStats: any): Promise<any>;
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
}

function geminiProvider(): AIProvider {
  const apiKey = env.GEMINI_API_KEY;
  const model = "gemini-1.5-flash";
  const baseUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  async function callGemini(prompt: string): Promise<any> {
    const res = await fetch(baseUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.7, maxOutputTokens: 4096 },
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Gemini API error (${res.status}): ${text}`);
    }
    return res.json();
  }

  function extractText(result: any): string {
    return result?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  }

  return {
    name: "gemini" as const,
    isConfigured: () => Boolean(apiKey),
    async generateProblem(prompt: string) {
      const result = await callGemini(prompt);
      const text = extractText(result);
      try {
        const jsonStart = text.indexOf("{");
        const jsonEnd = text.lastIndexOf("}");
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
        }
        return { provider: "gemini", draft: { title: "AI Generated Problem", description: text, difficulty: "MEDIUM" } };
      } catch {
        return { provider: "gemini", draft: { title: "AI Generated Problem", description: text, difficulty: "MEDIUM" } };
      }
    },
    async reviewCode(code: string, language: string, problemDescription: string) {
      const prompt = `Review this code:\nLanguage: ${language}\nProblem: ${problemDescription}\nCode:\n${code}\nProvide a JSON response with: review, issues, suggestions, score (0-100).`;
      const result = await callGemini(prompt);
      const text = extractText(result);
      try {
        const jsonStart = text.indexOf("{");
        const jsonEnd = text.lastIndexOf("}");
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
        }
        return { provider: "gemini", review: text };
      } catch {
        return { provider: "gemini", review: text };
      }
    },
    async coachPerformance(userStats: any) {
      const prompt = `Analyze this student's performance and provide coaching:\n${JSON.stringify(userStats, null, 2)}\nProvide JSON with: strengths, weaknesses, recommendations.`;
      const result = await callGemini(prompt);
      const text = extractText(result);
      try {
        const jsonStart = text.indexOf("{");
        const jsonEnd = text.lastIndexOf("}");
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
        }
        return { provider: "gemini", coaching: text };
      } catch {
        return { provider: "gemini", coaching: text };
      }
    },
  };
}

function groqProvider(): AIProvider {
  const apiKey = env.GROQ_API_KEY;
  const baseUrl = "https://api.groq.com/openai/v1/chat/completions";

  async function callGroq(prompt: string): Promise<any> {
    const res = await fetch(baseUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "llama-3.1-8b-instant",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.7,
        max_tokens: 4096,
      }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`Groq API error (${res.status}): ${text}`);
    }
    return res.json();
  }

  return {
    name: "groq" as const,
    isConfigured: () => Boolean(apiKey),
    async generateProblem(prompt: string) {
      const result = await callGroq(prompt);
      const text = result?.choices?.[0]?.message?.content || "";
      try {
        const jsonStart = text.indexOf("{");
        const jsonEnd = text.lastIndexOf("}");
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
        }
        return { provider: "groq", draft: { title: "AI Generated Problem", description: text, difficulty: "MEDIUM" } };
      } catch {
        return { provider: "groq", draft: { title: "AI Generated Problem", description: text, difficulty: "MEDIUM" } };
      }
    },
    async reviewCode(code: string, language: string, problemDescription: string) {
      const prompt = `Review this code:\nLanguage: ${language}\nProblem: ${problemDescription}\nCode:\n${code}\nProvide a JSON response with: review, issues, suggestions, score (0-100).`;
      const result = await callGroq(prompt);
      const text = result?.choices?.[0]?.message?.content || "";
      try {
        const jsonStart = text.indexOf("{");
        const jsonEnd = text.lastIndexOf("}");
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
        }
        return { provider: "groq", review: text };
      } catch {
        return { provider: "groq", review: text };
      }
    },
    async coachPerformance(userStats: any) {
      const prompt = `Analyze this student's performance and provide coaching:\n${JSON.stringify(userStats, null, 2)}\nProvide JSON with: strengths, weaknesses, recommendations.`;
      const result = await callGroq(prompt);
      const text = result?.choices?.[0]?.message?.content || "";
      try {
        const jsonStart = text.indexOf("{");
        const jsonEnd = text.lastIndexOf("}");
        if (jsonStart >= 0 && jsonEnd > jsonStart) {
          return JSON.parse(text.slice(jsonStart, jsonEnd + 1));
        }
        return { provider: "groq", coaching: text };
      } catch {
        return { provider: "groq", coaching: text };
      }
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
  generateProblem: (prompt: string) => provider.generateProblem(prompt),
  reviewCode: (code: string, language: string, problemDescription: string) => provider.reviewCode(code, language, problemDescription),
  coachPerformance: (userStats: any) => provider.coachPerformance(userStats),
  isConfigured: () => provider.isConfigured(),
};

configureAI();
