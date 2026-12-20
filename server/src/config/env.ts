import dotenv from "dotenv";
import { z } from "zod";
import { resolve } from "path";

// Load .env from the server directory (where server/.env lives), regardless of CWD
dotenv.config({ path: resolve(__dirname, "../../.env") });

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.string().default("5000").transform((v) => parseInt(v, 10) || 5000),
  CLIENT_URL: z.string().url().optional(),
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid PostgreSQL connection string"),
  REDIS_URL: z.string().url().optional(),
  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET must be at least 32 chars"),
  JWT_REFRESH_SECRET: z.string().min(32, "JWT_REFRESH_SECRET must be at least 32 chars"),
  DOB_PEPPER: z.string().min(16, "DOB_PEPPER must be at least 16 chars"),
  JWT_ACCESS_EXPIRY: z.string().default("15m"),
  JWT_REFRESH_EXPIRY: z.string().default("7d"),
  AI_PROVIDER: z.string().default("gemini"),
  GEMINI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.string().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().email().optional(),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  APP_TIMEZONE: z.string().default("Asia/Kolkata"),
  CORS_ORIGIN: z.string().default("http://localhost:5173"),
  COOKIE_SECURE: z.string().default("false").transform((v) => v === "true"),

  // --- Compiler (Hosted Judge0 Cloud primary, Docker optional) ---
  COMPILER_PROVIDER: z.string().default("judge0"),
  COMPILER_ENGINE_URL: z.string().url().optional().or(z.literal("")),
  JUDGE0_CE_URL: z.string().url().default("https://ce.judge0.com"),
  JUDGE0_EXTRA_CE_URL: z.string().url().default("https://extra-ce.judge0.com"),
  COMPILER_ENGINE_API_KEY: z.string().optional(),
  COMPILER_EXECUTION_ENABLED: z.string().default("false").transform((v) => v === "true"),
  COMPILER_MAX_CONCURRENT_CONTAINERS: z.string().default("2").transform((v) => parseInt(v, 10) || 2),
  COMPILER_TIMEOUT_MS: z.string().default("20000").transform((v) => parseInt(v, 10) || 20000),
  COMPILER_WORKER_CONCURRENCY: z.string().default("2").transform((v) => parseInt(v, 10) || 2),
  COMPILER_MAX_SOURCE_BYTES: z.string().default("65536").transform((v) => parseInt(v, 10) || 65536),
  COMPILER_RUN_TIMEOUT_MS: z.string().default("5000").transform((v) => parseInt(v, 10) || 5000),
  COMPILER_COMPILE_TIMEOUT_MS: z.string().default("15000").transform((v) => parseInt(v, 10) || 15000),
  COMPILER_MEMORY_LIMIT_MB: z.string().default("256").transform((v) => parseInt(v, 10) || 256),
  COMPILER_ML_MEMORY_LIMIT_MB: z.string().default("512").transform((v) => parseInt(v, 10) || 512),
  COMPILER_MAX_OUTPUT_BYTES: z.string().default("65536").transform((v) => parseInt(v, 10) || 65536),
  COMPILER_MAX_PROCESSES: z.string().default("64").transform((v) => parseInt(v, 10) || 64),
  COMPILER_NETWORK_DISABLED: z.string().default("true").transform((v) => v !== "false"),
  COMPILER_DEMO_ALLOWLIST: z.string().optional(),

  // --- Anti-cheating policy ---
  MAX_ASSESSMENT_VIOLATIONS: z.string().default("1").transform((v) => parseInt(v, 10) || 1),
});

export const env = envSchema.parse(process.env);

// Required secrets that must exist for the platform to function
export const requiredSecrets = [
  "DATABASE_URL",
  "JWT_ACCESS_SECRET",
  "JWT_REFRESH_SECRET",
];

export function validateRequiredSecrets() {
  const missing = requiredSecrets.filter((key) => !env[key as keyof typeof env]);
  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variables: ${missing.join(", ")}. Copy .env.example to .env and fill in the values.`
    );
  }
  if (!env.COMPILER_ENGINE_API_KEY) {
    console.warn(
      "[WARN] COMPILER_ENGINE_API_KEY is not set. Docker compiler execution will be unavailable."
    );
  }
  if (!env.GEMINI_API_KEY && !env.GROQ_API_KEY) {
    console.warn(
      "[WARN] No AI API keys configured. AI features will be unavailable but core platform functions normally."
    );
  }
}
