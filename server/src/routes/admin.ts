import { Router, Response, NextFunction } from "express";
import crypto from "crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma";
import { invalidateCachePrefix } from "../lib/cache";
import { listLabPrograms, updateLabProgram, deleteLabProgram } from "../services/labProgramLibrary.service";
import { listConsolidatedAttendance } from "../services/attendance.service";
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
  startAdminContest,
  completeAdminContest,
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
router.post("/contests/:contestId/start", startAdminContest);
router.post("/contests/:contestId/complete", completeAdminContest);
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

router.get("/attendance", async (req: AuthRequest, res, next) => {
  try {
    const data = await listConsolidatedAttendance({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 50),
    });
    res.json({ success: true, data });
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

router.get("/academic/backup", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const [students, faculty, allocations, labRecords, attendance, feedback, battles, contests] =
      await Promise.all([
        prisma.studentMaster.findMany(),
        prisma.facultyProfile.findMany(),
        prisma.labAllocation.findMany(),
        prisma.laboratoryRecord.findMany(),
        prisma.attendance.findMany(),
        prisma.feedbackResponse.findMany(),
        prisma.codingBattle.findMany(),
        prisma.contest.findMany(),
      ]);

    const payload = {
      exportedAt: new Date().toISOString(),
      exportedBy: req.user?.email || req.user?.id,
      counts: {
        students: students.length,
        faculty: faculty.length,
        allocations: allocations.length,
        labRecords: labRecords.length,
        attendance: attendance.length,
        feedback: feedback.length,
        battles: battles.length,
        contests: contests.length,
      },
      data: { students, faculty, allocations, labRecords, attendance, feedback, battles, contests },
    };

    const json = JSON.stringify(payload);
    const checksum = crypto.createHash("sha256").update(json).digest("hex");

    await prisma.auditLog.create({
      data: {
        actorId: req.user!.id,
        action: "ACADEMIC_BACKUP_CREATED",
        resource: "AcademicDatabase",
        details: { checksum, counts: payload.counts } as any,
        ipAddress: req.ip || null,
      },
    });

    res.setHeader("Content-Type", "application/json");
    res.setHeader("X-Backup-Checksum", checksum);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="RGMCSE_ACADEMIC_BACKUP_${new Date().toISOString().slice(0, 10)}.json"`
    );
    res.send(json);
  } catch (err) {
    next(err);
  }
});

router.post("/academic/clear", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { password, confirmation } = req.body || {};
    if (!password || confirmation !== "CLEAR ACADEMIC DATA") {
      res.status(400).json({
        success: false,
        error: "Password and exact confirmation 'CLEAR ACADEMIC DATA' are required.",
      });
      return;
    }

    const admin = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, passwordHash: true, role: true },
    });
    if (!admin || !(await bcrypt.compare(String(password), admin.passwordHash))) {
      res.status(401).json({ success: false, error: "Invalid administrator password." });
      return;
    }

    const recentBackup = await prisma.auditLog.findFirst({
      where: {
        action: "ACADEMIC_BACKUP_CREATED",
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!recentBackup) {
      res.status(400).json({
        success: false,
        error: "Create and verify an Academic Backup within the last 24 hours before clearing data.",
      });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      const delViolations = await tx.violation.deleteMany({});
      const delFeedback = await tx.feedbackResponse.deleteMany({});
      const delAttendance = await tx.attendance.deleteMany({});
      const delEntries = await tx.labRecordEntry.deleteMany({});
      const delRecords = await tx.laboratoryRecord.deleteMany({});
      const delSubs = await tx.submission.deleteMany({});
      const delSolved = await tx.solvedProblem.deleteMany({});
      const delBattles = await tx.codingBattle.deleteMany({});
      const delContests = await tx.contest.deleteMany({});
      const delAlloc = await tx.labAllocation.deleteMany({});
      const delProfiles = await tx.codingProfile.deleteMany({});
      const delMaster = await tx.studentMaster.deleteMany({});
      const delUsers = await tx.user.deleteMany({
        where: { role: { in: ["STUDENT", "FACULTY"] } },
      });

      await tx.auditLog.create({
        data: {
          actorId: req.user!.id,
          action: "ACADEMIC_DATA_CLEARED",
          resource: "AcademicDatabase",
          details: {
            backupId: recentBackup.id,
            deletedUsers: delUsers.count,
            deletedStudentMaster: delMaster.count,
            deletedAllocations: delAlloc.count,
            deletedSubmissions: delSubs.count,
            deletedLabRecords: delRecords.count,
          } as any,
          ipAddress: req.ip || null,
        },
      });

      return {
        deletedUsers: delUsers.count,
        deletedStudentMaster: delMaster.count,
        deletedAllocations: delAlloc.count,
        deletedSubmissions: delSubs.count,
        deletedLabRecords: delRecords.count,
        deletedViolations: delViolations.count,
        deletedFeedback: delFeedback.count,
        deletedAttendance: delAttendance.count,
        deletedEntries: delEntries.count,
        deletedSolved: delSolved.count,
        deletedBattles: delBattles.count,
        deletedContests: delContests.count,
        deletedCodingProfiles: delProfiles.count,
      };
    });

    await invalidateCachePrefix("leaderboard:").catch(() => {});
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.get("/students/reset-preview", async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const studentUsers = await prisma.user.findMany({
      where: { role: "STUDENT" },
      select: { id: true },
    });
    const studentUserIds = studentUsers.map((u) => u.id);

    const [
      studentMasterCount,
      studentProfileCount,
      labAllocationCount,
      submissionCount,
      solvedProblemCount,
      labRecordCount,
      labRecordEntryCount,
      labScoreCount,
      internalMarkCount,
      attendanceCount,
      feedbackResponseCount,
      violationCount,
      codingProfileCount,
      notificationCount,
      battleParticipantCount,
      contestRegistrationCount,
      facultyUserCount,
      facultyMasterCount,
      adminUserCount,
      contestCount,
      questionCount,
      scheduleCount,
      latestBackup,
    ] = await Promise.all([
      prisma.studentMaster.count(),
      prisma.studentProfile.count(),
      prisma.labAllocation.count(),
      prisma.submission.count(),
      prisma.solvedProblem.count(),
      prisma.laboratoryRecord.count(),
      prisma.labRecordEntry.count(),
      prisma.labScore.count(),
      prisma.internalAssessment.count(),
      prisma.attendance.count(),
      prisma.feedbackResponse.count(),
      prisma.violation.count(),
      prisma.codingProfile.count(),
      studentUserIds.length > 0
        ? prisma.notification.count({ where: { userId: { in: studentUserIds } } })
        : Promise.resolve(0),
      studentUserIds.length > 0
        ? prisma.battleParticipant.count({ where: { userId: { in: studentUserIds } } })
        : Promise.resolve(0),
      studentUserIds.length > 0
        ? prisma.contestRegistration.count({ where: { userId: { in: studentUserIds } } })
        : Promise.resolve(0),
      prisma.user.count({ where: { role: "FACULTY", deletedAt: null } }),
      prisma.facultyMaster.count({ where: { isActive: true } }),
      prisma.user.count({ where: { role: { in: ["ADMIN", "SUPER_ADMIN"] }, deletedAt: null } }),
      prisma.contest.count({ where: { deletedAt: null } }),
      prisma.question.count(),
      prisma.recurringLabSchedule.count(),
      prisma.auditLog.findFirst({
        where: { action: "ACADEMIC_BACKUP_CREATED" },
        orderBy: { createdAt: "desc" },
        select: { id: true, createdAt: true, details: true },
      }),
    ]);

    res.json({
      success: true,
      data: {
        dryRun: true,
        willDelete: {
          studentUsers: studentUserIds.length,
          studentMaster: studentMasterCount,
          studentProfiles: studentProfileCount,
          labAllocations: labAllocationCount,
          submissions: submissionCount,
          solvedProblems: solvedProblemCount,
          laboratoryRecords: labRecordCount,
          labRecordEntries: labRecordEntryCount,
          labScores: labScoreCount,
          internalMarks: internalMarkCount,
          attendance: attendanceCount,
          feedbackResponses: feedbackResponseCount,
          violations: violationCount,
          codingProfiles: codingProfileCount,
          studentNotifications: notificationCount,
          battleParticipants: battleParticipantCount,
          contestRegistrations: contestRegistrationCount,
        },
        willPreserve: {
          facultyUsers: facultyUserCount,
          activeFacultyMaster: facultyMasterCount,
          adminUsers: adminUserCount,
          contests: contestCount,
          questions: questionCount,
          recurringLabSchedules: scheduleCount,
        },
        latestBackup,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.post("/students/reset", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { password, confirmation } = req.body || {};
    if (!password || confirmation !== "RESET STUDENT DATA") {
      res.status(400).json({
        success: false,
        error: "Password and exact confirmation 'RESET STUDENT DATA' are required.",
      });
      return;
    }

    const admin = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, passwordHash: true, role: true },
    });
    if (!admin || !admin.passwordHash) {
      res.status(401).json({ success: false, error: "Invalid administrator account." });
      return;
    }
    const pwdValid = admin.passwordHash.startsWith("$argon2")
      ? await (await import("argon2")).default.verify(admin.passwordHash, String(password))
      : await bcrypt.compare(String(password), admin.passwordHash);
    if (!pwdValid) {
      res.status(401).json({ success: false, error: "Invalid administrator password." });
      return;
    }

    const recentBackup = await prisma.auditLog.findFirst({
      where: {
        action: "ACADEMIC_BACKUP_CREATED",
        createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
      },
      orderBy: { createdAt: "desc" },
    });
    if (!recentBackup) {
      res.status(400).json({
        success: false,
        error: "Create and verify a backup via /api/admin/academic/backup within the last 24 hours before resetting student data.",
      });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      const studentUsers = await tx.user.findMany({
        where: { role: "STUDENT" },
        select: { id: true },
      });
      const studentUserIds = studentUsers.map((u) => u.id);

      const delViolations = await tx.violation.deleteMany({});
      const delFeedback = await tx.feedbackResponse.deleteMany({});
      const delAttendance = await tx.attendance.deleteMany({});
      const delEntries = await tx.labRecordEntry.deleteMany({});
      const delRecords = await tx.laboratoryRecord.deleteMany({});
      const delLabScores = await tx.labScore.deleteMany({});
      const delInternalMarks = await tx.internalAssessment.deleteMany({});
      const delSubs = await tx.submission.deleteMany({});
      const delSolved = await tx.solvedProblem.deleteMany({});
      const delAlloc = await tx.labAllocation.deleteMany({});
      const delCodingProfiles = await tx.codingProfile.deleteMany({});
      const delBattleParticipants = studentUserIds.length > 0
        ? await tx.battleParticipant.deleteMany({ where: { userId: { in: studentUserIds } } })
        : { count: 0 };
      const delContestRegs = studentUserIds.length > 0
        ? await tx.contestRegistration.deleteMany({ where: { userId: { in: studentUserIds } } })
        : { count: 0 };
      const delNotifications = studentUserIds.length > 0
        ? await tx.notification.deleteMany({ where: { userId: { in: studentUserIds } } })
        : { count: 0 };
      const delRefresh = studentUserIds.length > 0
        ? await tx.refreshToken.deleteMany({ where: { userId: { in: studentUserIds } } })
        : { count: 0 };
      const delStudentProfiles = await tx.studentProfile.deleteMany({});
      const delMaster = await tx.studentMaster.deleteMany({});
      const delUsers = await tx.user.deleteMany({ where: { role: "STUDENT" } });

      await tx.auditLog.create({
        data: {
          actorId: req.user!.id,
          action: "STUDENT_DATA_RESET",
          resource: "StudentDatabase",
          details: {
            backupId: recentBackup.id,
            deletedStudentUsers: delUsers.count,
            deletedStudentMaster: delMaster.count,
            deletedAllocations: delAlloc.count,
            deletedSubmissions: delSubs.count,
            deletedLabRecords: delRecords.count,
          } as any,
          ipAddress: req.ip || null,
        },
      });

      return {
        deletedStudentUsers: delUsers.count,
        deletedStudentMaster: delMaster.count,
        deletedStudentProfiles: delStudentProfiles.count,
        deletedAllocations: delAlloc.count,
        deletedSubmissions: delSubs.count,
        deletedSolvedProblems: delSolved.count,
        deletedLabRecords: delRecords.count,
        deletedLabRecordEntries: delEntries.count,
        deletedLabScores: delLabScores.count,
        deletedInternalMarks: delInternalMarks.count,
        deletedAttendance: delAttendance.count,
        deletedFeedback: delFeedback.count,
        deletedViolations: delViolations.count,
        deletedCodingProfiles: delCodingProfiles.count,
        deletedBattleParticipants: delBattleParticipants.count,
        deletedContestRegistrations: delContestRegs.count,
        deletedNotifications: delNotifications.count,
        revokedRefreshTokens: delRefresh.count,
      };
    });

    await Promise.all([
      invalidateCachePrefix("leaderboard:").catch(() => {}),
      invalidateCachePrefix("hod:").catch(() => {}),
      invalidateCachePrefix("faculty:").catch(() => {}),
      invalidateCachePrefix("student:").catch(() => {}),
    ]);

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});

router.post("/students/promote", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const fromYear = Number(req.body?.fromYear);
    const fromSemester = Number(req.body?.fromSemester);
    const toYear = Number(req.body?.toYear);
    const toSemester = Number(req.body?.toSemester);
    if (
      !Number.isInteger(fromYear) ||
      !Number.isInteger(fromSemester) ||
      !Number.isInteger(toYear) ||
      !Number.isInteger(toSemester) ||
      toYear < 1 ||
      toYear > 4 ||
      toSemester < 1 ||
      toSemester > 2
    ) {
      res.status(400).json({ success: false, error: "Valid from/to year (1-4) and semester (1-2) are required." });
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const m = await tx.studentMaster.updateMany({
        where: { isActive: true, year: fromYear, semester: fromSemester },
        data: { year: toYear, semester: toSemester },
      });
      const u = await tx.user.updateMany({
        where: { role: "STUDENT", year: fromYear, semester: fromSemester },
        data: { year: toYear, semester: toSemester },
      });
      await tx.auditLog.create({
        data: {
          actorId: req.user!.id,
          action: "STUDENTS_PROMOTED",
          resource: "StudentMaster",
          details: { fromYear, fromSemester, toYear, toSemester, masterUpdated: m.count, usersUpdated: u.count } as any,
          ipAddress: req.ip || null,
        },
      });
      return { masterUpdated: m.count, usersUpdated: u.count };
    });

    await invalidateCachePrefix("leaderboard:").catch(() => {});
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

export default router;
