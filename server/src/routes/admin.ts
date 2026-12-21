import { Router, Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { listLabPrograms, updateLabProgram, deleteLabProgram } from "../services/labProgramLibrary.service";
import { analyzeSubmissionSimilarity } from "../services/plagiarism.service";
import {
  scanDemoData,
  previewDemoCleanup,
  clearDemoData,
  getDemoCleanupHistory,
} from "../services/demoData.service";
import { getHodStudents, listHodFacultyCredentials } from "../services/portal.service";
import {
  getDashboardStats,
  getRecentActivity,
  getSuspiciousActivities,
  listContests,
  listProposals,
  processProposal,
  getAuditLogs,
  getPlatformSettings,
  updatePlatformSetting,
} from "../controllers/admin.controller";
import {
  createAdminContest,
  updateAdminContest,
  publishAdminContest,
  cancelAdminContest,
  getAdminContestDetails,
  addQuestionToAdminContest,
  assignEligibleStudentsToContest,
} from "../controllers/adminContest.controller";
import { authenticate, requireAuth, authorize, AuthRequest } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth, authorize("ADMIN", "SUPER_ADMIN"));

router.get("/dashboard", getDashboardStats);
router.get("/activity", getRecentActivity);
router.get("/suspicious", getSuspiciousActivities);
router.get("/contests", listContests);
router.post("/contests", createAdminContest);
router.put("/contests/:contestId", updateAdminContest);
router.post("/contests/:contestId/publish", publishAdminContest);
router.post("/contests/:contestId/cancel", cancelAdminContest);
router.get("/contests/:contestId/details", getAdminContestDetails);
router.post("/contests/:contestId/questions", addQuestionToAdminContest);
router.post("/contests/:contestId/assign-students", assignEligibleStudentsToContest);

// HOD Battle Management & Monitoring
router.get("/battles", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : undefined;
    const typeFilter = req.query.type ? String(req.query.type).toUpperCase() : undefined;
    const where: any = {};
    if (statusFilter && statusFilter !== "ALL") where.status = statusFilter;
    if (typeFilter && typeFilter !== "ALL") where.type = typeFilter;

    const [battles, totalCount, activeCount, waitingCount, completedCount, cancelledCount] = await Promise.all([
      prisma.codingBattle.findMany({
        where,
        orderBy: { createdAt: "desc" },
        take: 100,
        include: {
          creator: { select: { id: true, fullName: true, registrationNumber: true } },
          winner: { select: { id: true, fullName: true, registrationNumber: true } },
          participants: {
            include: { user: { select: { id: true, fullName: true, registrationNumber: true, section: true } } },
            orderBy: [{ score: "desc" }, { joinedAt: "asc" }],
          },
          battleQuestions: {
            include: { question: { select: { id: true, title: true, difficulty: true, maxMarks: true } } },
            orderBy: { orderIndex: "asc" },
          },
          _count: { select: { participants: true } },
        },
      }),
      prisma.codingBattle.count(),
      prisma.codingBattle.count({ where: { status: "STARTED" } }),
      prisma.codingBattle.count({ where: { status: "WAITING" } }),
      prisma.codingBattle.count({ where: { status: "COMPLETED" } }),
      prisma.codingBattle.count({ where: { status: "CANCELLED" } }),
    ]);

    const battleIds = battles.map((b) => b.id);
    const violations = battleIds.length
      ? await prisma.violation.findMany({
          where: { contestId: { in: battleIds } },
          orderBy: { timestamp: "desc" },
          take: 100,
          include: {
            student: {
              include: { user: { select: { fullName: true, registrationNumber: true } } },
            },
          },
        })
      : [];

    res.json({
      success: true,
      data: {
        battles,
        summary: {
          total: totalCount,
          active: activeCount,
          waiting: waitingCount,
          completed: completedCount,
          cancelled: cancelledCount,
          violations: violations.length,
        },
        violations,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/battles/export", async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const battles = await prisma.codingBattle.findMany({
      orderBy: { createdAt: "desc" },
      take: 250,
      include: {
        creator: { select: { fullName: true, registrationNumber: true } },
        winner: { select: { fullName: true, registrationNumber: true } },
        _count: { select: { participants: true } },
      },
    });
    const header = "Battle ID,Title,Mode,Status,Participants,Creator,Winner,Created At\n";
    const lines = battles.map((b) =>
      [
        b.id,
        `"${String(b.title || "").replace(/"/g, '""')}"`,
        b.type,
        b.status,
        b._count.participants,
        `"${b.creator?.registrationNumber || b.creator?.fullName || ""}"`,
        `"${b.winner?.registrationNumber || b.winner?.fullName || "-"}"`,
        b.createdAt.toISOString(),
      ].join(",")
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="rgmcse-battles-report.csv"');
    res.send(header + lines.join("\n"));
  } catch (err) {
    next(err);
  }
});
router.get("/proposals", listProposals);
router.post("/proposals/:proposalId/process", processProposal);
router.get("/audit-logs", getAuditLogs);
router.get("/settings", getPlatformSettings);
router.put("/settings/:key", updatePlatformSetting);
router.post("/settings", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const entries = Object.entries(req.body || {});
    for (const [key, val] of entries) {
      await prisma.platformSettings.upsert({
        where: { key },
        create: { key, value: val as any, updatedBy: req.user?.id },
        update: { value: val as any, updatedBy: req.user?.id },
      });
    }
    res.json({ success: true, data: req.body });
  } catch (err) {
    next(err);
  }
});

router.get("/question-bank", async (req, res, next) => {
  try {
    const subjectCode = (req.query.subjectCode as string) || undefined;
    const data = await listLabPrograms({ subjectCode, includeDrafts: true });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.patch("/question-bank/:id", async (req, res, next) => {
  try {
    const data = await updateLabProgram(req.params.id, req.body);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.delete("/question-bank/:id", async (req, res, next) => {
  try {
    const data = await deleteLabProgram(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/live-labs", async (_req, res, next) => {
  try {
    const sessions = await prisma.labSchedule.findMany({
      include: { subject: { select: { name: true, code: true } }, section: { select: { name: true } } },
      orderBy: { scheduledStartAt: "desc" },
      take: 50,
    });
    res.json({
      success: true,
      data: sessions.map((s) => ({
        id: s.id,
        title: s.title,
        subject: s.subject?.name || "Lab",
        section: s.section?.name || "All",
        status: s.status,
        scheduledStartAt: s.scheduledStartAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/attendance", async (_req, res, next) => {
  try {
    const rows = await prisma.attendance.findMany({
      include: {
        student: { include: { user: { select: { fullName: true, registrationNumber: true } } } },
        labSchedule: { select: { title: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({
      success: true,
      data: rows.map((r) => ({
        id: r.id,
        studentName: r.student?.user?.fullName || "Student",
        registrationNumber: r.student?.user?.registrationNumber || "-",
        sessionTitle: r.labSchedule?.title || "Lab Session",
        status: r.status,
        markedAt: r.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/violations", async (_req, res, next) => {
  try {
    const rows = await prisma.violation.findMany({
      include: {
        student: { include: { user: { select: { fullName: true, registrationNumber: true } } } },
        labSchedule: { select: { title: true, subject: { select: { code: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json({
      success: true,
      data: rows.map((v) => ({
        id: v.id,
        attemptId: v.attemptId,
        studentName: v.student?.user?.fullName || "Student",
        registrationNumber: v.student?.user?.registrationNumber || "-",
        subjectCode: v.labSchedule?.subject?.code || (v.contestId ? "CONTEST" : "LAB"),
        sessionTitle: v.labSchedule?.title || (v.contestId ? "Coding Contest" : "Assessment"),
        type: v.type,
        severity: v.severity,
        reviewStatus: v.reviewStatus,
        reviewNotes: v.reviewNotes,
        actionTaken: v.actionTaken,
        description: v.description,
        timestamp: v.timestamp,
        createdAt: v.createdAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/plagiarism/:questionId", async (req, res, next) => {
  try {
    const data = await analyzeSubmissionSimilarity(req.params.questionId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/feedback", async (_req, res, next) => {
  try {
    const rows = await prisma.feedbackResponse.findMany({
      include: {
        feedbackForm: { select: { title: true } },
      },
      orderBy: { submittedAt: "desc" },
      take: 100,
    });
    res.json({
      success: true,
      data: rows.map((f) => ({
        id: f.id,
        studentName: f.isAnonymous ? "Anonymous" : f.studentId,
        formTitle: f.feedbackForm?.title || "Lab Feedback",
        rating: f.ratings,
        comments: f.comments,
        createdAt: f.submittedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/students", async (req, res, next) => {
  try {
    const data = await getHodStudents({
      search: (req.query.search as string) || undefined,
      section: (req.query.section as string) || undefined,
      group: (req.query.group as string) || undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 50,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/faculty", async (_req, res, next) => {
  try {
    const data = await listHodFacultyCredentials();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.get("/leaderboards", async (_req, res, next) => {
  try {
    const students = await prisma.user.findMany({
      where: { role: "STUDENT", deletedAt: null },
      select: {
        id: true,
        registrationNumber: true,
        fullName: true,
        section: true,
        submissions: { select: { status: true, score: true } },
      },
      take: 100,
    });
    const ranked = students
      .map((s) => ({
        id: s.id,
        registrationNumber: s.registrationNumber,
        fullName: s.fullName,
        section: s.section,
        solvedCount: s.submissions.filter((sub) => sub.status === "ACCEPTED").length,
        totalSubmissions: s.submissions.length,
        totalMarks: Math.round(s.submissions.reduce((acc, sub) => acc + (sub.score || 0), 0) * 100) / 100,
      }))
      .sort((a, b) => b.totalMarks - a.totalMarks || b.solvedCount - a.solvedCount);
    res.json({ success: true, data: ranked });
  } catch (err) {
    next(err);
  }
});

router.get("/reports", async (_req, res, next) => {
  try {
    const [totalSubmissions, acceptedSubmissions, totalStudents, totalFaculty, totalAllocations] = await Promise.all([
      prisma.submission.count(),
      prisma.submission.count({ where: { status: "ACCEPTED" } }),
      prisma.studentMaster.count(),
      prisma.facultyMaster.count({ where: { isActive: true } }),
      prisma.labAllocation.count({ where: { isActive: true } }),
    ]);
    const acceptanceRate = totalSubmissions > 0 ? Math.round((acceptedSubmissions / totalSubmissions) * 100) : 0;
    res.json({
      success: true,
      data: {
        totalSubmissions,
        acceptedSubmissions,
        acceptanceRate,
        totalStudents,
        totalFaculty,
        totalAllocations,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get("/demo-data/scan", async (_req, res, next) => {
  try {
    const data = await scanDemoData();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/demo-data/preview", async (req, res, next) => {
  try {
    const categories = Array.isArray(req.body?.categories) ? req.body.categories : undefined;
    const data = await previewDemoCleanup(categories);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

router.post("/demo-data/clear", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { password, confirmation, categories } = req.body || {};
    const data = await clearDemoData({
      actorId: req.user!.id,
      password: String(password || ""),
      confirmation: String(confirmation || ""),
      categories: Array.isArray(categories) ? categories : undefined,
      ipAddress: req.ip,
    });
    res.json({ success: true, data });
  } catch (err: any) {
    if (err?.statusCode) {
      res.status(err.statusCode).json({ success: false, message: err.message });
      return;
    }
    next(err);
  }
});

router.get("/demo-data/history", async (_req, res, next) => {
  try {
    const data = await getDemoCleanupHistory();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

export default router;
