import Redis from "ioredis";
import { logger } from "./logger";

interface MemEntry {
  value: string;
  expiresAt: number;
}

const MAX_MEM_ENTRIES = 500;
const memCache = new Map<string, MemEntry>();
const inflight = new Map<string, Promise<unknown>>();

let redisClient: Redis | null = null;
let redisChecked = false;

function getRedis(): Redis | null {
  if (redisChecked) return redisClient;
  redisChecked = true;
  const url = process.env.REDIS_URL;
  if (!url) return null;
  try {
    redisClient = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: true,
      connectTimeout: 2000,
    });
    redisClient.on("error", () => {
      // Fall back silently to bounded in-memory cache
    });
    void redisClient.connect().catch(() => {
      redisClient = null;
    });
  } catch {
    redisClient = null;
  }
  return redisClient;
}

function memGet(key: string): string | null {
  const entry = memCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    memCache.delete(key);
    return null;
  }
  return entry.value;
}

function memSet(key: string, value: string, ttlSeconds: number): void {
  if (memCache.size >= MAX_MEM_ENTRIES) {
    const oldest = memCache.keys().next().value;
    if (oldest) memCache.delete(oldest);
  }
  memCache.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export function getCacheHealth() {
  const r = getRedis();
  return {
    redisConfigured: Boolean(process.env.REDIS_URL),
    redisStatus: r ? r.status : "not_configured",
    l1Entries: memCache.size,
    maxL1Entries: MAX_MEM_ENTRIES,
    inflightKeys: inflight.size,
  };
}

export async function cacheAside<T>(
  key: string,
  ttlSeconds: number,
  loader: () => Promise<T>
): Promise<T> {
  // 1. Try bounded in-memory L1 cache first (sub-ms)
  const l1 = memGet(key);
  if (l1 !== null) {
    try {
      return JSON.parse(l1) as T;
    } catch {
      memCache.delete(key);
    }
  }

  // 2. Try Redis L2 cache if connected
  const r = getRedis();
  if (r && r.status === "ready") {
    try {
      const raw = await r.get(key);
      if (raw !== null) {
        memSet(key, raw, Math.min(ttlSeconds, 15));
        return JSON.parse(raw) as T;
      }
    } catch {
      // Graceful fallback
    }
  }

  // 3. Stampede protection via single-flight coalescing
  const existing = inflight.get(key);
  if (existing) {
    return existing as Promise<T>;
  }

  const p = loader()
    .then(async (data) => {
      try {
        const serialized = JSON.stringify(data);
        memSet(key, serialized, ttlSeconds);
        if (r && r.status === "ready") {
          await r.set(key, serialized, "EX", ttlSeconds).catch(() => {});
        }
      } catch (err) {
        logger.debug?.("Cache serialize skipped", { key, err: String(err) });
      }
      return data;
    })
    .finally(() => {
      inflight.delete(key);
    });

  inflight.set(key, p);
  return p;
}

export async function invalidateCachePrefix(prefix: string): Promise<void> {
  for (const k of Array.from(memCache.keys())) {
    if (k.startsWith(prefix)) memCache.delete(k);
  }
  const r = getRedis();
  if (r && r.status === "ready") {
    try {
      const keys = await r.keys(`${prefix}*`);
      if (keys.length > 0) {
        await r.del(...keys);
      }
    } catch {
      // Non-fatal
    }
  }
}
