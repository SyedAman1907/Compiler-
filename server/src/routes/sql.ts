import { Router } from "express";
import { authenticate, requireAuth, authorize, ensureNotSuspended } from "../middleware/auth";
import {
  evaluateSqlSubmission,
  executeSqlInWorkspace,
  getSqlQueryHistory,
  getSqlWorkspaceSchema,
  resetSqlWorkspace,
} from "../services/compiler/sql.service";
import { recordCodingActivityEvent } from "../services/placementLeaderboard.service";

const router = Router();
router.use(authenticate, requireAuth, ensureNotSuspended);

router.post("/execute", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const sql = String(req.body?.sql || req.body?.code || "");
    const workspaceKey = req.body?.workspaceKey ? String(req.body.workspaceKey) : "default";
    const result = await executeSqlInWorkspace(req.user!.id, sql, workspaceKey, {
      timeoutMs: req.body?.timeoutMs ? Number(req.body.timeoutMs) : undefined,
    });

    if (req.user?.role === "STUDENT" && result.status === "SUCCESS" && sql.trim().length >= 10) {
      void recordCodingActivityEvent(req.user.id, {
        eventType: "VALID_SUBMISSION",
        entityType: "COMPILER",
        sessionId: `sql-${Date.now()}`,
        codeLength: sql.trim().length,
      }).catch(() => {});
    }

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.get("/schema", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const workspaceKey = req.query.workspaceKey ? String(req.query.workspaceKey) : "default";
    const data = await getSqlWorkspaceSchema(req.user!.id, workspaceKey);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/history", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const workspaceKey = req.query.workspaceKey ? String(req.query.workspaceKey) : undefined;
    const data = await getSqlQueryHistory(req.user!.id, workspaceKey);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/reset", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const workspaceKey = req.body?.workspaceKey ? String(req.body.workspaceKey) : "default";
    const data = await resetSqlWorkspace(req.user!.id, workspaceKey);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/evaluate", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const data = await evaluateSqlSubmission({
      schemaSql: req.body?.schemaSql,
      seedSql: req.body?.seedSql,
      submittedSql: String(req.body?.submittedSql || req.body?.sql || ""),
      expectedRows: Array.isArray(req.body?.expectedRows) ? req.body.expectedRows : undefined,
      referenceSql: req.body?.referenceSql,
      verificationSql: req.body?.verificationSql,
      ordered: Boolean(req.body?.ordered),
      maxMarks: req.body?.maxMarks ? Number(req.body.maxMarks) : 10,
      timeoutMs: req.body?.timeoutMs ? Number(req.body.timeoutMs) : 5000,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
