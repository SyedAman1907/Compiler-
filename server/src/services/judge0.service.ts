import { env } from "../config/env";

export const LANGUAGE_IDS: Record<string, number> = {
  C: 50,
  CPP: 54,
  JAVA: 62,
  PYTHON: 71,
  JAVASCRIPT: 63,
};

export interface Judge0Submission {
  source_code: string;
  language_id: number;
  stdin?: string;
  expected_output?: string;
  cpu_time_limit?: number;
  memory_limit?: number;
  redirect_stderr_to_stdout?: boolean;
}

export interface Judge0Result {
  id: number;
  status: { id: number; description: string };
  stdout?: string;
  stderr?: string;
  compile_output?: string;
  time?: string;
  memory?: string;
  token?: string;
}

class Judge0Service {
  private baseUrl: string;
  private apiKey: string | undefined;

  constructor() {
    this.baseUrl = env.JUDGE0_API_URL?.replace(/\/$/, "") || "";
    this.apiKey = env.JUDGE0_API_KEY;
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey);
  }

  private headers() {
    const h: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      h["X-RapidAPI-Key"] = this.apiKey;
      h["X-RapidAPI-Host"] = new URL(this.baseUrl).host;
    }
    return h;
  }

  async submit(submission: Judge0Submission): Promise<Judge0Result> {
    if (!this.isConfigured()) {
      throw new Error(
        "Judge0 is not configured. Set JUDGE0_API_URL and JUDGE0_API_KEY to enable code execution."
      );
    }

    const response = await fetch(`${this.baseUrl}/submissions?base64_encoded=false&wait=true`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(submission),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`Judge0 API error (${response.status}): ${text}`);
    }

    return (await response.json()) as Judge0Result;
  }

  async submitBatch(submissions: Judge0Submission[]): Promise<Judge0Result[]> {
    if (!this.isConfigured()) {
      throw new Error(
        "Judge0 is not configured. Set JUDGE0_API_URL and JUDGE0_API_KEY to enable code execution."
      );
    }

    const response = await fetch(`${this.baseUrl}/submissions/batch?base64_encoded=false`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ submissions }),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(`Judge0 batch error (${response.status}): ${text}`);
    }

    return (await response.json()) as Judge0Result[];
  }

  async getSubmission(token: string): Promise<Judge0Result> {
    if (!this.isConfigured()) {
      throw new Error("Judge0 is not configured");
    }

    const response = await fetch(`${this.baseUrl}/submissions/${token}?base64_encoded=false`, {
      headers: this.headers(),
    });

    if (!response.ok) {
      throw new Error(`Judge0 fetch error (${response.status})`);
    }

    return (await response.json()) as Judge0Result;
  }
}

export const judge0 = new Judge0Service();
