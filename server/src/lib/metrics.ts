import os from "os";

const MAX_SAMPLES = 1000;
const durations = new Float64Array(MAX_SAMPLES);
let sampleCount = 0;
let writeIdx = 0;
let totalRequests = 0;
let totalErrors = 0;

interface MinuteBucket {
  minute: number;
  requests: number;
  errors: number;
}
const buckets: MinuteBucket[] = [];

export function recordHttpMetric(durationMs: number, statusCode: number): void {
  const safeDur = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
  durations[writeIdx] = safeDur;
  writeIdx = (writeIdx + 1) % MAX_SAMPLES;
  if (sampleCount < MAX_SAMPLES) sampleCount += 1;

  totalRequests += 1;
  const isError = statusCode >= 500;
  if (isError) totalErrors += 1;

  const currentMinute = Math.floor(Date.now() / 60_000);
  let bucket = buckets[buckets.length - 1];
  if (!bucket || bucket.minute !== currentMinute) {
    bucket = { minute: currentMinute, requests: 0, errors: 0 };
    buckets.push(bucket);
    if (buckets.length > 10) buckets.shift();
  }
  bucket.requests += 1;
  if (isError) bucket.errors += 1;
}

function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

export function getMetricsSnapshot() {
  const sample: number[] = [];
  for (let i = 0; i < sampleCount; i++) {
    sample.push(durations[i]);
  }
  sample.sort((a, b) => a - b);

  const nowMin = Math.floor(Date.now() / 60_000);
  const lastMinute = buckets.find((b) => b.minute === nowMin) ||
    buckets.find((b) => b.minute === nowMin - 1) || { requests: 0, errors: 0 };

  const mem = process.memoryUsage();
  const load = os.loadavg();

  return {
    uptimeSeconds: Math.floor(process.uptime()),
    totalRequests,
    totalErrors,
    requestsPerMinute: lastMinute.requests,
    errorsPerMinute: lastMinute.errors,
    errorRatePct:
      lastMinute.requests > 0
        ? Math.round((lastMinute.errors / lastMinute.requests) * 10_000) / 100
        : 0,
    latency: {
      sampleSize: sample.length,
      p50Ms: percentile(sample, 50),
      p95Ms: percentile(sample, 95),
      p99Ms: percentile(sample, 99),
    },
    memory: {
      rssMb: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      heapUsedMb: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
      heapTotalMb: Math.round((mem.heapTotal / 1024 / 1024) * 10) / 10,
    },
    cpuLoadAvg: Array.isArray(load) ? load.map((x) => Math.round(x * 100) / 100) : null,
    nodeVersion: process.version,
  };
}

export function resetMetricsForTest(): void {
  sampleCount = 0;
  writeIdx = 0;
  totalRequests = 0;
  totalErrors = 0;
  buckets.length = 0;
}
