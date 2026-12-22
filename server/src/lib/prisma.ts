import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function buildPooledUrl(): string | undefined {
  const raw = process.env.DATABASE_URL;
  if (!raw) return undefined;
  if (raw.includes("connection_limit=")) return raw;
  const limit = Math.max(5, Number(process.env.DB_CONNECTION_LIMIT || 10) || 10);
  const sep = raw.includes("?") ? "&" : "?";
  return `${raw}${sep}connection_limit=${limit}&connect_timeout=30&pool_timeout=30`;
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
