import { describe, it, expect } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";

const runDbTests = process.env.RUN_DB_TESTS === "true";

describe.skipIf(!runDbTests)("Database Integration Tests (RUN_DB_TESTS=true)", () => {
  const { app } = createApp();

  it("rejects unknown student registration number cleanly with 401 and releases connection", async () => {
    const res = await request(app).post("/api/auth/student/dob-login").send({
      registrationNumber: "99999Z9999",
      dateOfBirth: "01/01/2004",
    });
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    await prisma.$disconnect();
  }, 20000);
});
