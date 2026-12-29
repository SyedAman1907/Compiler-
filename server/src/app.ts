import "express-async-errors";
import express, { Application } from "express";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { authenticate, requireAuth, authorize } from "./middleware/auth";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import cookieParser from "cookie-parser";
import { Server as IOServer } from "socket.io";
import http from "http";
import path from "path";
import fs from "fs";
import { env } from "./config/env";
import { prisma } from "./lib/prisma";
import { logger } from "./lib/logger";
import { recordHttpMetric } from "./lib/metrics";
import { getCircuitBreaker, getAllBreakerStates } from "./lib/circuitBreaker";
import { errorHandler, notFound } from "./middleware/error";
import { rateLimiter } from "./middleware/rateLimit";
import { requestLogger } from "./middleware/requestLogger";
import { correlationIdMiddleware } from "./middleware/correlationId";
import { csrfProtection, csrfTokenHandler } from "./middleware/csrf";
import authRoutes from "./routes/auth";
import userRoutes from "./routes/users";
import contestRoutes from "./routes/contests";
import problemRoutes from "./routes/problems";
import submissionRoutes from "./routes/submissions";
import leaderboardRoutes from "./routes/leaderboard";
import adminRoutes from "./routes/admin";
import certificateRoutes from "./routes/certificates";
import notificationRoutes from "./routes/notifications";
import integrityRoutes from "./routes/integrity";
import aiRoutes from "./routes/ai";
import clubRoutes from "./routes/clubs";
import proposalRoutes from "./routes/proposals";
import streakRoutes from "./routes/streaks";
import achievementRoutes from "./routes/achievements";
import draftRoutes from "./routes/drafts";
import battleRoutes from "./features/battles/battle.routes";
import ratingRoutes from "./features/rating/rating.routes";
import contestExtensionsRoutes from "./routes/contest-extensions";
import aiCoachRoutes from "./features/ai-coach/ai-coach.routes";
import placementRoutes from "./features/placement/placement.routes";
import placementLeaderboardRoutes from "./routes/placementLeaderboard";
import systemDesignRoutes from "./features/system-design/system-design.routes";
import academicRoutes from "./routes/academic";
import academicImportRoutes from "./routes/academicImport";
import compilerRoutes from "./routes/compiler";
import sqlRoutes from "./routes/sql";
import portalRoutes from "./routes/portal";
import communityQuestionRoutes from "./routes/communityQuestions";
import facultyRoutes from "./routes/faculty";
import vivaRoutes from "./routes/viva";
import labRecordEntryRoutes from "./routes/labRecordEntry";
import contestProblemRoutes from "./routes/contestProblem";
import contestSubmissionRoutes from "./routes/contestSubmission";
import { ensureDraftLabSubjectsAndPrograms } from "./services/labProgramLibrary.service";
import { importRoutes } from "./controllers/import.controller";
import { profileRoutes } from "./controllers/profile.controller";
import { forumRoutes } from "./controllers/forum.controller";
import {
  studentDashboardHandler,
  getMlRoteQuestionHandler,
  leetCodeLeaderboardHandler,
} from "./controllers/portal.controller";
import { swaggerDocs } from "./utils/swagger";
import { socketHandler } from "./sockets/socketHandler";
import { setIo } from "./services/submission.service";
import { isFeatureEnabled } from "./services/featureFlag.service";
import { getSubmissionQueue } from "./queues/connection";

export interface AppWithIO {
  app: Application;
  io: IOServer;
  server: http.Server;
}

export function createApp(): AppWithIO {
  const app = express();
  app.set("trust proxy", 1);
  const server = http.createServer(app);

  // ---- Socket.IO with optional Redis adapter for multi-instance deployment ----
  const io = new IOServer(server, {
    cors: {
      origin: env.CORS_ORIGIN,
      credentials: true,
    },
    transports: ["websocket", "polling"],
  });

  // Attach Redis adapter when Redis is reachable (multi-instance support).
  // Degrades to in-memory adapter for single-instance / no-Redis environments.
  (async () => {
    try {
      const { createAdapter } = await import("@socket.io/redis-adapter");
      const { Redis } = await import("ioredis");
      const pubClient = new Redis(env.REDIS_URL || "redis://localhost:6379");
      const subClient = pubClient.duplicate();
      await Promise.all([pubClient.ping(), subClient.ping()]);
      io.adapter(createAdapter(pubClient, subClient));
      logger.info("[Socket.IO] Redis adapter attached");
    } catch (err) {
      logger.warn(
        "[Socket.IO] Redis adapter unavailable (single-instance mode): " +
          (err instanceof Error ? err.message : String(err)),
      );
    }
  })();

  app.set("trust proxy", 1);
  app.set("io", io);

  // Rolling in-memory request latency & error telemetry (bounded ring buffer, zero PII)
  app.use((req, res, next) => {
    const start = performance.now();
    res.on("finish", () => {
      if (req.path === "/health" || req.path === "/ready" || req.path === "/api/ready") return;
      recordHttpMetric(performance.now() - start, res.statusCode);
    });
    next();
  });

  // ---- Middleware ----
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          ...helmet.contentSecurityPolicy.getDefaultDirectives(),
          "worker-src": ["'self'", "blob:"],
          "img-src": ["'self'", "data:", "blob:"],
          "frame-src": ["'self'", "blob:"],
          "object-src": ["'self'", "blob:"],
        },
      },
    })
  );
  app.use(compression());
  // Allow configured origins, RAILWAY_PUBLIC_DOMAIN, localhost dev ports, and ALWAYS same-origin requests
  // (so renaming a Railway domain can never block module scripts/stylesheets with HTTP 500 CORS errors).
  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      if (!origin) return callback(null, { origin: true, credentials: true });

      const forwardedHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
        .split(",")[0]
        .trim()
        .toLowerCase();
      let originHost = "";
      try {
        originHost = new URL(origin).host.toLowerCase();
      } catch {}

      const railwayOrigin = process.env.RAILWAY_PUBLIC_DOMAIN
        ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}`
        : null;
      const isSameOrigin = Boolean(forwardedHost && originHost && forwardedHost === originHost);
      const isExplicitlyAllowed =
        (env.CORS_ORIGIN && origin === env.CORS_ORIGIN) ||
        (env.CLIENT_URL && origin === env.CLIENT_URL) ||
        (railwayOrigin && origin === railwayOrigin) ||
        /^http:\/\/localhost:\d+$/.test(origin);

      if (isSameOrigin || isExplicitlyAllowed) {
        return callback(null, { origin: true, credentials: true });
      }
      // Never throw 500 on static assets / unexpected origins — deny CORS headers cleanly instead.
      return callback(null, { origin: false });
    })
  );
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true, limit: "2mb" }));
  app.use(cookieParser());
  app.use(correlationIdMiddleware);
  app.use(requestLogger);
  app.use(rateLimiter);

  // ---- Health & readiness endpoints ----
  const compilerBreaker = getCircuitBreaker("compiler");

  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      service: "cynex-codearena-backend",
      time: new Date().toISOString(),
    });
  });

  // Version endpoint for deployment verification.
  // The commit/buildTime come from build-info.json, which is generated at
  // build time from the actual deployment source commit (git rev-parse HEAD,
  // or the RAILWAY_GIT_COMMIT env var on Railway). The manually configured
  // COMMIT_SHA env var MUST NOT override the compiled release SHA — that is
  // what caused the stale /api/version on production.
  app.get(["/version", "/api/version"], (_req, res) => {
    let commit = "unknown";
    let buildTime = "unknown";
    try {
      const buildInfoPath = join(__dirname, "..", "dist", "build-info.json");
      if (existsSync(buildInfoPath)) {
        const buildInfo = JSON.parse(readFileSync(buildInfoPath, "utf8"));
        commit = buildInfo.commit || commit;
        buildTime = buildInfo.buildTime || buildTime;
      }
    } catch {}
    // Runtime fallback: the deploy platform injects the actual source commit
    // via an environment variable. Use it when build-time capture was
    // unavailable. Never use the stale manual COMMIT_SHA var.
    if (commit === "unknown") {
      const runtimeCommitCandidates = [
        "RAILWAY_GIT_COMMIT",
        "RAILWAY_GIT_COMMIT_SHA",
        "GIT_COMMIT",
        "SOURCE_VERSION",
        "RENDER_GIT_COMMIT",
        "VERCEL_GIT_COMMIT",
        "COMMIT",
      ];
      for (const name of runtimeCommitCandidates) {
        const value = process.env[name];
        if (value && value.trim()) {
          commit = value.trim();
          break;
        }
      }
    }
    res.json({
      service: "cynex-codearena-backend",
      commit,
      buildTime,
      version: "2.0.0",
      time: new Date().toISOString(),
    });
  });

  // CSRF token endpoint - call after login to obtain a token for state-changing requests
  app.get("/api/csrf-token", csrfTokenHandler);

  app.get(["/ready", "/api/ready"], async (_req, res) => {
    const checks: Record<string, any> = {};
    let ready = true;

    // Database
    try {
      await prisma.$queryRaw`SELECT 1`;
      checks.database = "connected";
    } catch {
      checks.database = "disconnected";
      ready = false;
    }

    // Queue (Redis)
    try {
      const queue = await getSubmissionQueue();
      checks.queue = queue ? "connected" : "unavailable (inline fallback)";
    } catch {
      checks.queue = "unavailable";
    }

    // Circuit breakers
    checks.circuitBreakers = getAllBreakerStates();

    if (!ready) {
      res.status(503).json({ status: "not ready", time: new Date().toISOString(), checks });
      return;
    }

    res.json({ status: "ready", time: new Date().toISOString(), checks });
  });

  app.get("/health/details", async (_req, res) => {
    res.json({
      service: "cynex-codearena-backend",
      version: "2.0.0",
      time: new Date().toISOString(),
      database: "postgresql",
      queue: "bullmq (redis)",
      circuitBreakers: getAllBreakerStates(),
      ai: {
        provider: process.env.AI_PROVIDER || "gemini",
        configured: Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY),
      },
      compiler: {
        provider: process.env.COMPILER_PROVIDER || "docker",
        configured: Boolean(process.env.COMPILER_ENGINE_URL && process.env.COMPILER_ENGINE_API_KEY),
        executionEnabled: process.env.COMPILER_EXECUTION_ENABLED === "true",
        circuitBreaker: compilerBreaker.getState(),
      },
    });
  });

  swaggerDocs(app);

  // ---- Routes ----
  app.use("/api/auth", authRoutes);
  app.use("/api/users", userRoutes);
  app.use("/api/contests", contestRoutes);
  app.use("/api/problems", problemRoutes);
  app.use("/api/submissions", submissionRoutes);
  app.use("/api/leaderboard", leaderboardRoutes);
  app.use("/api/admin", adminRoutes);
  app.use("/api/certificates", certificateRoutes);
  app.use("/api/notifications", notificationRoutes);
  app.use("/api/integrity", integrityRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api/clubs", clubRoutes);
  app.use("/api/proposals", proposalRoutes);
  app.use("/api/streaks", streakRoutes);
  app.use("/api/achievements", achievementRoutes);
  app.use("/api/drafts", draftRoutes);
  app.use("/api/battles", battleRoutes);
  app.use("/api/rating", ratingRoutes);
  app.use("/api/contest-extensions", contestExtensionsRoutes);
  app.use("/api/ai-coach", aiCoachRoutes);
  app.use("/api/placement", placementRoutes);
app.use("/api/placement-leaderboard", placementLeaderboardRoutes);
  app.use("/api/system-design", systemDesignRoutes);
app.use("/api/academic", academicRoutes);
app.use("/api/import", academicImportRoutes);
app.use("/api/compiler", compilerRoutes);
app.use("/api/compiler/sql", sqlRoutes);
app.use("/api/portal", portalRoutes);
app.use("/api/community-questions", communityQuestionRoutes);

// Direct-path aliases for portal routes called at the documented short paths
// (/api/student/dashboard, /api/student/ml-rote-question, /api/leaderboard/leetcode).
// Keeps the /api/portal/* registrations intact while ensuring these routes
// respond at their listed paths too (401 when unauthenticated, not 404).
app.get(
  "/api/student/dashboard",
  authenticate,
  requireAuth,
  authorize("STUDENT"),
  studentDashboardHandler,
);
app.get(
  "/api/student/ml-rote-question",
  authenticate,
  requireAuth,
  authorize("STUDENT"),
  getMlRoteQuestionHandler,
);
app.get(
  "/api/leaderboard/leetcode",
  authenticate,
  requireAuth,
  leetCodeLeaderboardHandler,
);

  app.use("/api/faculty", facultyRoutes);
app.use("/api/viva", vivaRoutes);
app.use("/api/lab-records", labRecordEntryRoutes);
app.use("/api/contests", contestProblemRoutes);
app.use("/api/contests", contestSubmissionRoutes);
  void ensureDraftLabSubjectsAndPrograms();

// Credential import (HOD Excel import)
const hodAuth = [authenticate, requireAuth, authorize("ADMIN", "SUPER_ADMIN")];

importRoutes.forEach(({ method, path, handler }) => {
  const middlewares = path === "/history" ? handler : [...hodAuth, ...handler];
  (app as any)[method](`/api/hod/import${path}`, ...middlewares);
});

// Student profile (includes /profile and /profile/validate-leetcode)
profileRoutes.forEach(({ method, path, handler }) => {
  if (path.startsWith("/profile")) {
    (app as any)[method](`/api/student${path}`, ...handler);
  }
});

// HOD student management
profileRoutes.forEach(({ method, path, handler }) => {
  if (path.startsWith("/students")) {
    (app as any)[method](`/api/hod${path}`, ...handler);
  }
});

// Forum
forumRoutes.forEach(({ method, path, handler }) => {
  (app as any)[method](`/api/forum${path}`, ...handler);
});

  // ---- Frontend (built Vite SPA served from the same origin) ----
  const clientDist = path.resolve(__dirname, "../../client/dist");
  if (fs.existsSync(path.join(clientDist, "index.html"))) {
    app.use(
      "/assets",
      express.static(path.join(clientDist, "assets"), {
        index: false,
        maxAge: "1y",
        immutable: true,
        fallthrough: false,
      })
    );
    app.use(
      express.static(clientDist, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith(".html")) {
            res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
            res.setHeader("Pragma", "no-cache");
          } else {
            res.setHeader("Cache-Control", "public, max-age=3600");
          }
        },
      })
    );
    // Return 404 for missing asset/file requests instead of serving index.html
    app.get(/\.(js|mjs|css|map|png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|json)$/i, (_req, res) => {
      res.status(404).type("text/plain").send("Asset not found");
    });
    app.get(/^\/(?!api\/|api-docs|socket\.io|health|ready|version|assets\/).*/, (_req, res) => {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  // CSRF protection for state-changing requests (exempts GET/HEAD/OPTIONS and /api/auth)
  app.use(csrfProtection);

  app.use(notFound);
  app.use(errorHandler);

  socketHandler(io);
  setIo(io);

  return { app, io, server };
}

export default createApp;
