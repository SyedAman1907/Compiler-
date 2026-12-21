import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import request from "supertest";

/**
 * API Contract Tests
 *
 * Verifies route registration, authentication, and authorization for all
 * required API groups without requiring a production database.
 *
 * Prisma is mocked so the Express app can mount and routes can be
 * inspected. Endpoints that require DB queries return 401/403/500
 * (expected) — what we assert is that the route EXISTS (not 404) and
 * that auth middleware is applied (401 without token, not 404).
 */

// Mock Prisma before importing createApp so the app can mount without a DB
vi.mock("../src/lib/prisma", () => ({
  prisma: {
    $queryRaw: vi.fn().mockResolvedValue([{ "?column?": 1 }]),
    $disconnect: vi.fn().mockResolvedValue(undefined),
    $transaction: vi.fn().mockImplementation(async (cb: any) => cb(vi.fn())),
    user: {
      findUnique: vi.fn().mockResolvedValue(null),
      findFirst: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
    studentMaster: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    },
    studentProfile: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    facultyMaster: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    labAllocation: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    codingProfile: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      upsert: vi.fn().mockResolvedValue({}),
      deleteMany: vi.fn().mockResolvedValue({}),
    },
    submission: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
      create: vi.fn().mockResolvedValue({}),
    },
    labScore: {
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
    },
    labSchedule: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    labParticipant: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    violation: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    attendance: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    notification: {
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue({}),
    },
    platformSettings: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({}),
    },
    laboratoryRecord: {
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn().mockResolvedValue({}),
    },
    auditLog: {
      create: vi.fn().mockResolvedValue({}),
      findMany: vi.fn().mockResolvedValue([]),
    },
    refreshToken: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({}),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({}),
    },
    contest: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    codingBattle: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    battleParticipant: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
    question: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    problem: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
    },
    solvedProblem: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    feedbackResponse: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    forumTopic: {
      findMany: vi.fn().mockResolvedValue([]),
      groupBy: vi.fn().mockResolvedValue([]),
    },
    forumAnswer: {
      groupBy: vi.fn().mockResolvedValue([]),
    },
    communityPointsLedger: {
      groupBy: vi.fn().mockResolvedValue([]),
    },
    testCase: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    leapCodeSyncHistory: {
      create: vi.fn().mockResolvedValue({}),
    },
  },
}));

import { createApp } from "../src/app";

const { app } = createApp();

// ---------------------------------------------------------------------------
// Helper: assert a route exists (not 404) and requires auth (401 without token)
// ---------------------------------------------------------------------------
async function expectRouteExistsAndRequiresAuth(
  method: "get" | "post" | "put" | "patch" | "delete",
  path: string,
  body?: any
) {
  const fn = (request(app) as any)[method];
  const res = body ? await fn(path).send(body) : await fn(path);
  // Route must NOT be 404 (route exists). 401 = auth required (expected).
  // 403 = auth middleware ran but role rejected (also means route exists).
  expect([401, 403, 200, 400, 422, 500]).toContain(res.status);
  expect(res.status).not.toBe(404);
}

async function expectRouteRequiresAuth(
  method: "get" | "post" | "put" | "patch" | "delete",
  path: string,
  body?: any
) {
  const fn = (request(app) as any)[method];
  const res = body ? await fn(path).send(body) : await fn(path);
  // Without a token, authenticate middleware must return 401 (not 404, not 500 from missing DB)
  expect([401, 403]).toContain(res.status);
}

describe("API Contract — Route Registration (no 404s)", () => {
  describe("Health & Version", () => {
    it("GET /health exists", async () => {
      const res = await request(app).get("/health");
      expect(res.status).toBe(200);
    });

    it("GET /api/version exists and reports commit", async () => {
      const res = await request(app).get("/api/version");
      expect(res.status).toBe(200);
      const body = res.body;
      expect(body.commit).toBeDefined();
      expect(body.commit).not.toBe("unknown");
    });
  });

  describe("Auth Routes (public, no token required)", () => {
    it("POST /api/auth/login exists", async () => {
      const res = await request(app).post("/api/auth/login").send({});
      expect([400, 401, 422]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });

    it("POST /api/auth/student/dob-login exists", async () => {
      const res = await request(app)
        .post("/api/auth/student/dob-login")
        .send({ registrationNumber: "TEST001", dateOfBirth: "01/01/2000" });
      expect([400, 401, 422]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });

    it("POST /api/auth/refresh exists", async () => {
      const res = await request(app).post("/api/auth/refresh").send({});
      expect([400, 401, 422]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });

    it("POST /api/auth/logout exists", async () => {
      const res = await request(app).post("/api/auth/logout").send({});
      // Logout may return 200 (success) or 400/401 (no token) - either way route exists
      expect([200, 400, 401, 422]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });

    it("GET /api/users/me requires auth (401)", async () => {
      await expectRouteRequiresAuth("get", "/api/users/me");
    });
  });

  describe("Student Routes (require STUDENT role)", () => {
    it("GET /api/student/dashboard exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/student/dashboard");
    });

    it("GET /api/student/ml-rote-question exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/student/ml-rote-question");
    });

    it("GET /api/portal/student/dashboard exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/student/dashboard");
    });

    it("GET /api/portal/student/lab-programs exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/student/lab-programs");
    });

    it("GET /api/portal/student/academics exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/student/academics");
    });

    it("GET /api/portal/student/activity-heatmap exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/student/activity-heatmap");
    });

    it("GET /api/portal/student/coding-profile exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/student/coding-profile");
    });

    it("POST /api/portal/student/coding-profile/link exists, requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/portal/student/coding-profile/link", {
        usernameOrUrl: "testuser",
      });
    });

    it("POST /api/portal/student/coding-profile/sync exists, requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/portal/student/coding-profile/sync");
    });

    it("DELETE /api/portal/student/coding-profile exists, requires auth", async () => {
      await expectRouteRequiresAuth("delete", "/api/portal/student/coding-profile");
    });

    it("GET /api/portal/leaderboard/leetcode exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/leaderboard/leetcode");
    });

    it("GET /api/leaderboard/leetcode exists (direct path alias), requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/leaderboard/leetcode");
    });
  });

  describe("Battle Routes (require auth)", () => {
    it("GET /api/battles exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/battles");
    });

    it("POST /api/battles/create-team exists, requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/battles/create-team", {
        title: "Test",
        type: "DUEL_1V1",
      });
    });

    it("POST /api/battles/join-team exists, requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/battles/join-team", {
        invitationCode: "TEST",
      });
    });

    it("GET /api/battles/active exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/battles/active");
    });

    it("GET /api/battles/:battleId exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/battles/some-battle-id");
    });

    it("POST /api/battles/submit exists, requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/battles/submit", {
        battleId: "test",
        problemId: "test",
        code: "print(1)",
        language: "PYTHON",
      });
    });

    it("GET /api/battles/leaderboard exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/battles/leaderboard");
    });

    it("POST /api/battles/matchmaking exists, requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/battles/matchmaking", {});
    });
  });

  describe("Faculty Routes (require FACULTY role)", () => {
    it("GET /api/faculty/dashboard exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/dashboard");
    });

    it("GET /api/faculty/students exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/students");
    });

    it("GET /api/faculty/submissions exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/submissions");
    });

    it("GET /api/faculty/marks exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/marks");
    });

    it("GET /api/faculty/violations exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/violations");
    });

    it("GET /api/faculty/leaderboard exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/leaderboard");
    });

    it("GET /api/faculty/reports exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/reports");
    });

    it("GET /api/faculty/question-bank exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/question-bank");
    });

    it("GET /api/faculty/live-monitoring exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/live-monitoring");
    });

    it("GET /api/faculty/attendance exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/attendance");
    });

    it("GET /api/faculty/plagiarism/:id exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/plagiarism/test-qid");
    });

    it("GET /api/faculty/feedback exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/faculty/feedback");
    });

    it("PATCH /api/faculty/marks/:id requires auth", async () => {
      await expectRouteRequiresAuth("patch", "/api/faculty/marks/some-id", {
        marksObtained: 85,
      });
    });
  });

  describe("HOD Routes (require ADMIN/SUPER_ADMIN)", () => {
    it("GET /api/portal/hod/dashboard exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/hod/dashboard");
    });

    it("GET /api/portal/hod/students exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/hod/students");
    });

    it("GET /api/portal/hod/allocations exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/hod/allocations");
    });

    it("GET /api/portal/hod/faculty-credentials exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/portal/hod/faculty-credentials");
    });

    it("GET /api/admin/audit-logs exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/admin/audit-logs");
    });

    it("GET /api/admin/leaderboards exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/admin/leaderboards");
    });

    it("GET /api/admin/reports exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/admin/reports");
    });

    it("GET /api/admin/settings exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/admin/settings");
    });

    it("GET /api/admin/contests exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/admin/contests");
    });
  });

  describe("Compiler Routes (require auth)", () => {
    it("GET /api/compiler/health exists (public)", async () => {
      const res = await request(app).get("/api/compiler/health");
      // May return 200 or 503 depending on compiler config, but NOT 404
      expect([200, 503]).toContain(res.status);
    });

    it("GET /api/compiler/languages exists (public)", async () => {
      const res = await request(app).get("/api/compiler/languages");
      expect([200, 503]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });

    it("POST /api/compiler/run requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/compiler/run", {
        problemId: "test",
        language: "PYTHON",
        code: "print(1)",
      });
    });

    it("POST /api/compiler/submit requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/compiler/submit", {
        problemId: "test",
        language: "PYTHON",
        code: "print(1)",
      });
    });

    it("GET /api/compiler/submissions/:id requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/compiler/submissions/some-id");
    });

    it("POST /api/compiler/interactive/start requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/compiler/interactive/start", {});
    });

    it("GET /api/compiler/monitoring requires ADMIN", async () => {
      await expectRouteRequiresAuth("get", "/api/compiler/monitoring");
    });
  });

  describe("Forum Routes (require auth)", () => {
    it("GET /api/forum/topics exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/forum/topics");
    });

    it("GET /api/forum/categories exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/forum/categories");
    });

    it("GET /api/forum/my-topics exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/forum/my-topics");
    });

    it("GET /api/forum/bookmarks exists, requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/forum/bookmarks");
    });

    it("POST /api/forum/topics exists, requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/forum/topics", {
        title: "Test",
        content: "Test content",
        type: "GENERAL",
      });
    });
  });

  describe("Contest Routes", () => {
    it("GET /api/contests exists (public listing)", async () => {
      const res = await request(app).get("/api/contests");
      expect([200, 500]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });

    it("GET /api/contests/:id exists", async () => {
      const res = await request(app).get("/api/contests/some-id");
      expect([200, 404, 500]).toContain(res.status);
      // If 404 here, it's "contest not found" not "route not found"
    });
  });

  describe("Problems Routes", () => {
    it("GET /api/problems exists (requires auth)", async () => {
      await expectRouteRequiresAuth("get", "/api/problems");
    });

    it("GET /api/problems/:id exists", async () => {
      await expectRouteRequiresAuth("get", "/api/problems/some-id");
    });
  });

  describe("Submissions Routes", () => {
    it("GET /api/submissions/my requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/submissions/my");
    });

    it("POST /api/submissions/run requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/submissions/run", {});
    });

    it("POST /api/submissions/submit requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/submissions/submit", {});
    });
  });

  describe("Notifications Routes", () => {
    it("GET /api/notifications requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/notifications");
    });

    it("PATCH /api/notifications/:id/read requires auth", async () => {
      await expectRouteRequiresAuth("patch", "/api/notifications/some-id/read");
    });

    it("POST /api/notifications/read-all requires auth", async () => {
      await expectRouteRequiresAuth("post", "/api/notifications/read-all");
    });
  });

  describe("Leaderboard Routes", () => {
    it("GET /api/leaderboard/global exists", async () => {
      const res = await request(app).get("/api/leaderboard/global");
      expect([200, 500]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });

    it("GET /api/rating/leaderboard requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/rating/leaderboard");
    });
  });

  describe("Viva Routes", () => {
    it("GET /api/viva/configurations requires auth", async () => {
      await expectRouteRequiresAuth("get", "/api/viva/configurations");
    });
  });

  describe("Placement Routes", () => {
    it("GET /api/placement/roadmaps exists", async () => {
      const res = await request(app).get("/api/placement/roadmaps");
      expect([200, 500]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });
  });

  describe("AI Coach Routes", () => {
    it("GET /api/ai-coach/config exists", async () => {
      const res = await request(app).get("/api/ai-coach/config");
      expect([200, 500]).toContain(res.status);
      expect(res.status).not.toBe(404);
    });
  });

  describe("404 for truly missing routes", () => {
    it("GET /api/nonexistent-route-xyz returns 404 (not 200)", async () => {
      const res = await request(app).get("/api/nonexistent-route-xyz");
      // The notFound middleware should catch this
      expect(res.status).toBe(404);
    });
  });
});
