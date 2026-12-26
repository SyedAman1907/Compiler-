import { Router } from "express";
import { authenticate, requireAuth, authorize, ensureNotSuspended } from "../middleware/auth";
import { prisma } from "../lib/prisma";
import {
  buildStudentPlacementPdf,
  capturePlacementSnapshot,
  createOrUpdateTrainingPlan,
  exportPlacementReport,
  getActivePlacementPolicy,
  getPlacementLeaderboard,
  getStudentPlacementIntelligence,
  listPlacementPolicyHistory,
  previewPlacementPolicyChanges,
  recordCodingActivityEvent,
  restoreDefaultPlacementPolicy,
  savePlacementPolicy,
  upsertProblemBenchmark,
  type PlacementFilters,
  type PlacementViewer,
} from "../services/placementLeaderboard.service";

const router = Router();
router.use(authenticate, requireAuth, ensureNotSuspended);

function parseFilters(query: any): PlacementFilters {
  const validRange = ["today", "week", "month", "semester", "custom"].includes(String(query.range))
    ? (String(query.range) as PlacementFilters["range"])
    : "semester";
  return {
    academicYear: query.academicYear ? String(query.academicYear) : undefined,
    department: query.department ? String(query.department) : undefined,
    year: query.year ? Number(query.year) : undefined,
    semester: query.semester ? Number(query.semester) : undefined,
    subjectCode: query.subjectCode ? String(query.subjectCode) : undefined,
    facultyId: query.facultyId ? String(query.facultyId) : undefined,
    section: query.section ? String(query.section) : undefined,
    group: query.group ? String(query.group) : undefined,
    range: validRange,
    startDate: query.startDate ? String(query.startDate) : undefined,
    endDate: query.endDate ? String(query.endDate) : undefined,
    search: query.search ? String(query.search) : undefined,
    sortBy: query.sortBy ? String(query.sortBy) : undefined,
    sortDir: query.sortDir === "asc" ? "asc" : query.sortDir === "desc" ? "desc" : undefined,
    page: Math.max(1, Number(query.page) || 1),
    limit: Math.min(200, Math.max(1, Number(query.limit) || 25)),
  };
}

async function resolveViewer(req: any): Promise<PlacementViewer> {
  let regNo: string | null = req.user?.registrationNumber || null;
  if (!regNo && req.user?.id) {
    const u = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { registrationNumber: true },
    });
    regNo = u?.registrationNumber || null;
  }
  return {
    userId: req.user!.id,
    role: req.user!.role,
    registrationNumber: regNo,
  };
}

// Combined, lab, consistency, solving-time, frequency, skills, growth
const TAB_MAP: Record<string, "combined" | "lab" | "consistency" | "solving-time" | "frequency" | "skills" | "growth"> = {
  combined: "combined",
  lab: "lab",
  consistency: "consistency",
  "solving-time": "solving-time",
  frequency: "frequency",
  skills: "skills",
  growth: "growth",
};

router.get("/overview", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const viewer = await resolveViewer(req);
    const data = await getPlacementLeaderboard("combined", parseFilters(req.query), viewer);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/tab/:tab", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const tab = TAB_MAP[String(req.params.tab)] || "combined";
    const viewer = await resolveViewer(req);
    const data = await getPlacementLeaderboard(tab, parseFilters(req.query), viewer);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get(
  "/students/:registrationNumber",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const viewer = await resolveViewer(req);
      const data = await getStudentPlacementIntelligence(req.params.registrationNumber, viewer);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/students/:registrationNumber/report.pdf",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const viewer = await resolveViewer(req);
      const { buffer, filename } = await buildStudentPlacementPdf(req.params.registrationNumber, viewer);
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  }
);

// Validated coding activity heartbeat (students only — anti-manipulation dedupe)
router.post("/activity", authorize("STUDENT"), async (req: any, res, next) => {
  try {
    const data = await recordCodingActivityEvent(req.user!.id, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Exports (Staff only: CSV, XLSX, PDF)
router.get("/export", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const viewer = await resolveViewer(req);
    const reportType = String(req.query.type || "combined");
    const fmt = String(req.query.format || "xlsx").toLowerCase();
    const format: "csv" | "xlsx" | "pdf" = fmt === "csv" ? "csv" : fmt === "pdf" ? "pdf" : "xlsx";
    const { buffer, contentType, filename } = await exportPlacementReport(
      reportType,
      format,
      parseFilters(req.query),
      viewer
    );
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    next(err);
  }
});

// Training recommendations / plans (HOD & Faculty read; HOD write)
router.get("/training-plans", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const plans = await prisma.placementTrainingPlan.findMany({ orderBy: { updatedAt: "desc" }, take: 100 });
    res.json({ success: true, data: plans });
  } catch (err) {
    next(err);
  }
});

router.post("/training-plans", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const data = await createOrUpdateTrainingPlan(req.body || {}, {
      userId: req.user!.id,
      role: req.user!.role,
    });
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// HOD-only policy configuration, preview, restore, audit history, benchmarks, snapshots
router.get("/policy", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), async (_req, res, next) => {
  try {
    const data = await getActivePlacementPolicy();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/policy/history", authorize("ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    const data = await listPlacementPolicyHistory();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/policy/preview", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const data = await previewPlacementPolicyChanges(req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put("/policy", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const data = await savePlacementPolicy(req.body || {}, {
      userId: req.user!.id,
      role: req.user!.role,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/policy/restore-defaults", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const data = await restoreDefaultPlacementPolicy({
      userId: req.user!.id,
      role: req.user!.role,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.put("/benchmarks", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const data = await upsertProblemBenchmark(req.body || {}, {
      userId: req.user!.id,
      role: req.user!.role,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/snapshots", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const pt = String(req.body?.periodType || "WEEKLY").toUpperCase();
    const periodType: "DAILY" | "WEEKLY" | "MONTHLY" | "SEMESTER" =
      pt === "DAILY" || pt === "MONTHLY" || pt === "SEMESTER" ? pt : "WEEKLY";
    const data = await capturePlacementSnapshot(periodType, req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
