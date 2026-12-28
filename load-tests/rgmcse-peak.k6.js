import http from "k6/http";
import { check, sleep } from "k6";

/**
 * RGMCSE Compiler — Reusable k6 Load, Stress, and Spike Test Suite
 *
 * Usage (staging environment ONLY):
 *   k6 run -e BASE_URL=https://staging.example.com load-tests/rgmcse-peak.k6.js
 *
 * Dedicated 800 concurrent / 5-minute window:
 *   k6 run -e BASE_URL=https://staging.example.com -e SCENARIO=peak800 load-tests/rgmcse-peak.k6.js
 *
 * Safety guard: refuses to run against production Railway host unless explicitly overridden.
 */
const BASE_URL = (__ENV.BASE_URL || "http://127.0.0.1:5000").replace(/\/+$/, "");
const SCENARIO = __ENV.SCENARIO || "ramp";

if (/compiler-production-91fef1f5\.up\.railway\.app/i.test(BASE_URL) && __ENV.ALLOW_PROD_LOAD_TEST !== "1") {
  throw new Error(
    "SAFETY GUARD: Refusing to execute load test against live production URL. Target an isolated staging URL instead."
  );
}

export const options =
  SCENARIO === "peak800"
    ? {
        stages: [
          { duration: "1m", target: 800 },
          { duration: "5m", target: 800 },
          { duration: "1m", target: 0 },
        ],
        thresholds: {
          http_req_failed: ["rate<0.005"],
          http_req_duration: ["p(95)<500", "p(99)<1200"],
        },
      }
    : {
        stages: [
          { duration: "30s", target: 100 },
          { duration: "1m", target: 300 },
          { duration: "1m", target: 500 },
          { duration: "2m", target: 800 },
          { duration: "1m", target: 1000 },
          { duration: "30s", target: 1200 }, // spike
          { duration: "1m", target: 0 },
        ],
        thresholds: {
          http_req_failed: ["rate<0.005"],
          http_req_duration: ["p(95)<500", "p(99)<1500"],
        },
      };

export default function () {
  const health = http.get(`${BASE_URL}/health`);
  check(health, { "health 200": (r) => r.status === 200 });

  const version = http.get(`${BASE_URL}/api/version`);
  check(version, { "version 200": (r) => r.status === 200 });

  const ready = http.get(`${BASE_URL}/api/ready`);
  check(ready, { "ready 200/503": (r) => r.status === 200 || r.status === 503 });

  if (__ENV.BEARER_TOKEN) {
    const authHeaders = { headers: { Authorization: `Bearer ${__ENV.BEARER_TOKEN}` } };
    const lb = http.get(`${BASE_URL}/api/portal/leaderboard/unified?page=1&limit=25`, authHeaders);
    check(lb, { "leaderboard 200": (r) => r.status === 200 });
  }

  sleep(1);
}
