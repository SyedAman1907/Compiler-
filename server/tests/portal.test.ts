import { describe, it, expect, vi } from "vitest";
import request from "supertest";

// Isolate unit & security guard tests from remote production PostgreSQL/Redis latency
vi.mock("../src/lib/prisma", () => ({
  prisma: {
    studentMaster: { findUnique: vi.fn().mockResolvedValue(null) },
    user: { findFirst: vi.fn().mockResolvedValue(null), findUnique: vi.fn().mockResolvedValue(null) },
    auditLog: { create: vi.fn().mockResolvedValue({ id: "audit-mock" }) },
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    $disconnect: vi.fn().mockResolvedValue(undefined),
  },
}));

import { createApp } from "../src/app";
import { normalizeDob } from "../src/utils/dateNormalization";

const { app } = createApp();

describe("Date Normalization (Excel & Auth)", () => {
  it("normalizes DD/MM/YYYY to canonical YYYY-MM-DD", () => {
    const res = normalizeDob("15/05/2005");
    expect(res.iso).toBe("2005-05-15");
    expect(res.display).toBe("15/05/2005");
    expect(res.error).toBeNull();
  });

  it("normalizes DD-MM-YYYY and YYYY-MM-DD identically", () => {
    expect(normalizeDob("01-01-2004").iso).toBe("2004-01-01");
    expect(normalizeDob("2004-01-01").iso).toBe("2004-01-01");
  });

  it("handles Excel serial dates accurately", () => {
    // 37987 = 2004-01-01 in Excel serial date system
    const res = normalizeDob(37987);
    expect(res.iso).toBe("2004-01-01");
    expect(res.error).toBeNull();
  });

  it("rejects future dates and invalid calendar dates", () => {
    expect(normalizeDob("31/02/2005").iso).toBeNull();
    expect(normalizeDob("01/01/2099").iso).toBeNull();
  });

  it("flags ambiguous MM/DD/YYYY dates", () => {
    const res = normalizeDob("05/25/2005");
    expect(res.iso).toBeNull();
    expect(res.ambiguous).toBe(true);
  });
});

describe("API Health & Security Guards", () => {
  it("GET /health returns ok", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
  });

  it("GET /health/details returns service metadata", async () => {
    const res = await request(app).get("/health/details");
    expect(res.status).toBe(200);
    expect(res.body.service).toBe("cynex-codearena-backend");
  });

  it("POST /api/auth/register is removed (404)", async () => {
    const res = await request(app).post("/api/auth/register").send({
      email: "test@example.com",
      password: "Password123!",
    });
    expect(res.status).toBe(404);
  });

  it("POST /api/auth/student/dob-login rejects invalid date format with 400", async () => {
    const res = await request(app).post("/api/auth/student/dob-login").send({
      registrationNumber: "24091A0501",
      dateOfBirth: "31/02/2005",
    });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it("POST /api/auth/student/dob-login rejects unknown student with 401", async () => {
    const res = await request(app).post("/api/auth/student/dob-login").send({
      registrationNumber: "99999Z9999",
      dateOfBirth: "01/01/2004",
    });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
  }, 15000);

  it("protects /api/portal/*, /api/student/profile, and /api/forum/topics from unauthenticated access", async () => {
    const r1 = await request(app).get("/api/portal/student/dashboard");
    const r2 = await request(app).get("/api/portal/hod/dashboard");
    const r3 = await request(app).get("/api/student/profile");
    const r4 = await request(app).get("/api/forum/topics");
    const r5 = await request(app).get("/api/admin/demo-data/scan");
    const r6 = await request(app).post("/api/admin/demo-data/clear").send({});
    expect(r1.status).toBe(401);
    expect(r2.status).toBe(401);
    expect(r3.status).toBe(401);
    expect(r4.status).toBe(401);
    expect(r5.status).toBe(401);
    expect(r6.status).toBe(401);
  });
});
