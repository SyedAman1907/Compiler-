import dotenv from "dotenv";
import { resolve } from "path";
import { z } from "zod";

dotenv.config({ path: resolve(__dirname, "../../.env") });

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.string().default("4000").transform((v) => parseInt(v, 10) || 4000),
  COMPILER_ENGINE_API_KEY: z.string().min(16, "COMPILER_ENGINE_API_KEY must be at least 16 chars"),
  COMPILER_EXECUTION_ENABLED: z.string().default("false").transform((v) => v === "true"),
  COMPILER_MAX_CONCURRENT_CONTAINERS: z.string().default("2").transform((v) => Math.max(1, parseInt(v, 10) || 2)),
  COMPILER_RUN_TIMEOUT_MS: z.string().default("5000").transform((v) => parseInt(v, 10) || 5000),
  COMPILER_COMPILE_TIMEOUT_MS: z.string().default("15000").transform((v) => parseInt(v, 10) || 15000),
  COMPILER_MEMORY_LIMIT_MB: z.string().default("256").transform((v) => parseInt(v, 10) || 256),
  COMPILER_ML_MEMORY_LIMIT_MB: z.string().default("512").transform((v) => parseInt(v, 10) || 512),
  COMPILER_MAX_OUTPUT_BYTES: z.string().default("65536").transform((v) => parseInt(v, 10) || 65536),
  COMPILER_MAX_SOURCE_BYTES: z.string().default("65536").transform((v) => parseInt(v, 10) || 65536),
  COMPILER_MAX_PROCESSES: z.string().default("64").transform((v) => parseInt(v, 10) || 64),
  COMPILER_NETWORK_DISABLED: z.string().default("true").transform((v) => v !== "false"),
  DOCKER_SOCKET_PATH: z.string().optional(),
  DOCKER_RUNTIME: z.string().optional(), // e.g., "runsc" (gVisor) in hardened Linux production
  REDIS_URL: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error("[CompilerEngine] Invalid environment configuration:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
