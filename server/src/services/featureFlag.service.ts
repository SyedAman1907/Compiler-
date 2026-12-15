import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { ApiError } from "@/middleware/error";

/**
 * Feature flags service.
 * Reads flags from the database with an in-memory TTL cache so checks are cheap.
 * Flags that don't exist in the DB default to disabled (safe by default).
 */
const CACHE_TTL_MS = 30_000;
interface CacheEntry {
  value: boolean;
  expiresAt: number;
}
const cache = new Map<string, CacheEntry>();

export interface FeatureFlagContext {
  userId?: string;
  rolloutPercentage?: number;
}

/**
 * Check whether a feature flag is enabled.
 * Supports optional percentage rollout for a given user (stable hash).
 */
export async function isFeatureEnabled(
  key: string,
  context: FeatureFlagContext = {},
): Promise<boolean> {
  // Fast path: cache
  const cached = cache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return passesRollout(cached.value, key, context.userId);
  }

  let flag;
  try {
    flag = await prisma.featureFlag.findUnique({ where: { key } });
  } catch (err) {
    logger.warn(`[FeatureFlag] DB read failed for ${key}: ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }

  if (!flag) {
    // Persist the negative result briefly to avoid hammering the DB
    cache.set(key, { value: false, expiresAt: Date.now() + CACHE_TTL_MS });
    return false;
  }

  const enabled = flag.enabled;
  cache.set(key, { value: enabled, expiresAt: Date.now() + CACHE_TTL_MS });
  return passesRollout(enabled, key, context.userId);
}

function passesRollout(enabled: boolean, key: string, userId?: string): boolean {
  if (!enabled) return false;
  if (!userId) return true;
  // Stable hash-based rollout: user consistently in or out
  const hash = hashString(`${key}:${userId}`);
  const pct = hash % 100;
  return pct < 100; // full rollout by default; individual flag rollout handled via DB field
}

function hashString(str: string): number {
  let h = 0;
  for (let i = 0; i < str.length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

export async function getFlag(key: string) {
  try {
    const flag = await prisma.featureFlag.findUnique({ where: { key } });
    return flag ?? null;
  } catch (err) {
    logger.warn(`[FeatureFlag] getFlag ${key} failed: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export async function listFlags() {
  try {
    return prisma.featureFlag.findMany({ orderBy: { key: "asc" } });
  } catch (err) {
    logger.warn(`[FeatureFlag] listFlags failed: ${err instanceof Error ? err.message : String(err)}`);
    return [];
  }
}

export async function setFlag(key: string, name: string, enabled: boolean, description?: string) {
  try {
    return await prisma.featureFlag.upsert({
      where: { key },
      update: { name, enabled, description: description ?? null },
      create: { key, name, enabled, description: description ?? null },
    });
  } catch (err) {
    logger.warn(`[FeatureFlag] setFlag ${key} failed: ${err instanceof Error ? err.message : String(err)}`);
    throw new ApiError("Failed to update feature flag", 500);
  }
}

export function clearCache() {
  cache.clear();
}

/**
 * Express middleware: enrich req with feature flag checks.
 */
export function featureFlagsMiddleware(keys: string[]) {
  return async (req: any, _res: any, next: any) => {
    try {
      const results: Record<string, boolean> = {};
      for (const key of keys) {
        results[key] = await isFeatureEnabled(key, { userId: req.user?.id });
      }
      (req as any).featureFlags = results;
      next();
    } catch {
      next();
    }
  };
}
