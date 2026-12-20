import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

// Mock Prisma before importing createApp
vi.mock("../src/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    $disconnect: vi.fn().mockResolvedValue(undefined),
    platformSettings: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    },
    user: {
      update: vi.fn().mockResolvedValue({}),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
    },
  },
}));

import { createApp } from "../src/app";

const { app } = createApp();

describe("Security - Correlation ID", () => {
  it("generates a correlation ID for every request", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.headers["x-correlation-id"]).toBeDefined();
    expect(typeof res.headers["x-correlation-id"]).toBe("string");
    expect(res.headers["x-correlation-id"]!.length).toBeGreaterThan(0);
  });

  it("propagates client-provided correlation ID", async () => {
    const clientId = "client-123-abc";
    const res = await request(app)
      .get("/health")
      .set("x-correlation-id", clientId);
    expect(res.status).toBe(200);
    expect(res.headers["x-correlation-id"]).toBe(clientId);
  });
});

describe("Security - CSRF Protection", () => {
  it("GET /api/csrf-token returns a token", async () => {
    const res = await request(app).get("/api/csrf-token");
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.csrfToken).toBeDefined();
    expect(res.headers["set-cookie"]).toBeDefined();
    // Cookie should contain csrf_token
    const cookie = res.headers["set-cookie"]!.find((c: string) =>
      c.startsWith("csrf_token=")
    );
    expect(cookie).toBeDefined();
  });

  it("rejects POST to non-auth endpoints without CSRF token", async () => {
    // First get a CSRF token
    const tokenRes = await request(app).get("/api/csrf-token");
    const cookie = tokenRes.headers["set-cookie"]!.find((c: string) =>
      c.startsWith("csrf_token=")
    )!;

    // Now make a state-changing request without CSRF token
    const res = await request(app)
      .post("/api/viva/configurations")
      .set("Cookie", cookie)
      .send({ labScheduleId: "test", questionId: "test" });
    // Should get 403 (CSRF missing) or 401 (auth missing) - either way not success
    expect([401, 403]).toContain(res.status);
  });

  it("accepts POST with valid CSRF token and cookie", async () => {
    // Get CSRF token
    const tokenRes = await request(app).get("/api/csrf-token");
    const token = tokenRes.body.data.csrfToken;
    const cookie = tokenRes.headers["set-cookie"]!.find((c: string) =>
      c.startsWith("csrf_token=")
    )!;

    // Make request with CSRF token header and cookie (will fail auth but not CSRF)
    const res = await request(app)
      .post("/api/viva/configurations")
      .set("Cookie", cookie)
      .set("x-csrf-token", token)
      .send({ labScheduleId: "test", questionId: "test" });
    // Should get 401 (auth missing) not 403 (CSRF mismatch)
    expect(res.status).not.toBe(403);
  });

  it("exempts safe methods from CSRF", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
  });
});

describe("Security - Error Handling", () => {
  it("returns error JSON for API errors (not HTML)", async () => {
    const res = await request(app).get("/api/nonexistent-route");
    expect([404, 401, 403]).toContain(res.status);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBeDefined();
    expect(res.body.stack).toBeUndefined();
  });
});

describe("Security - Health Endpoint", () => {
  it("GET /health returns service info", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.service).toBeDefined();
  });


});
