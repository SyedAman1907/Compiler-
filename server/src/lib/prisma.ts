import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function buildPooledUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  const params: string[] = [];
  if (!raw.includes("connection_limit=")) {
    const limit = Math.max(5, Number(process.env.DB_CONNECTION_LIMIT || 10) || 10);
    params.push(`connection_limit=${limit}`);
  }
  if (!raw.includes("connect_timeout=")) params.push("connect_timeout=30");
  if (!raw.includes("pool_timeout=")) params.push("pool_timeout=30");
  if (!raw.includes("statement_timeout=") && !raw.includes("options=")) {
    const stmtTimeout = Math.max(5000, Number(process.env.DB_STATEMENT_TIMEOUT_MS || 15000) || 15000);
    params.push(`options=-c%20statement_timeout%3D${stmtTimeout}`);
  }
  if (params.length === 0) return raw;
  const sep = raw.includes("?") ? "&" : "?";
  return `${raw}${sep}${params.join("&")}`;
}

const datasourceUrl = buildPooledUrl();

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    ...(datasourceUrl ? { datasources: { db: { url: datasourceUrl } } } : {}),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export default prisma;
