import { describe, expect, it, beforeEach } from "vitest";
import { recordHttpMetric, getMetricsSnapshot, resetMetricsForTest } from "../src/lib/metrics";
import { cacheAside } from "../src/lib/cache";

describe("Metrics & Cache Resilience", () => {
  beforeEach(() => {
    resetMetricsForTest();
  });

  it("computes accurate rolling P50/P95/P99 latency and error rate", () => {
    for (let i = 1; i <= 100; i++) {
      recordHttpMetric(i, i === 100 ? 500 : 200);
    }
    const snap = getMetricsSnapshot();
    expect(snap.requestsPerMinute).toBe(100);
    expect(snap.errorsPerMinute).toBe(1);
    expect(snap.errorRatePct).toBe(1);
    expect(snap.latency.p50Ms).toBe(50);
    expect(snap.latency.p95Ms).toBe(95);
    expect(snap.latency.p99Ms).toBe(99);
    expect(snap.memory.rssMb).toBeGreaterThan(0);
  });

  it("coalesces concurrent cache-aside callers to prevent stampedes", async () => {
    let calls = 0;
    const loader = async () => {
      calls += 1;
      await new Promise((r) => setTimeout(r, 30));
      return { value: "shared-result" };
    };
    const key = `test:stampede:${Date.now()}`;
    const results = await Promise.all(Array.from({ length: 20 }, () => cacheAside(key, 60, loader)));
    expect(calls).toBe(1);
    expect(results.every((r) => r.value === "shared-result")).toBe(true);
  });
});
