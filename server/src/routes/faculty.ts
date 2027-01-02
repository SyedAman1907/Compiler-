import { Router, Response, NextFunction } from "express";
import { prisma } from "@/lib/prisma";
import { authenticate, requireAuth, authorize, AuthRequest } from "@/middleware/auth";
import { ApiError } from "@/middleware/error";
import {
  listLabPrograms,
  createLabProgram,
  updateLabProgram,
  deleteLabProgram,
} from "@/services/labProgramLibrary.service";
import { analyzeSubmissionSimilarity } from "@/services/plagiarism.service";
import { getFacultyDashboard, getFacultyStudents } from "@/services/portal.service";
import {
  exportAttendanceBuffer,
  listConsolidatedAttendance,
  markStudentAttendance,
} from "@/services/attendance.service";
import { invalidateCachePrefix } from "@/lib/cache";
import {
  exportSubmissionsBuffer,
  getSubmissionReviewDetail,
  listSubmissionsForReview,
  reviewSubmissionDecision,
} from "@/services/submissionReview.service";

const router = Router();
router.use(authenticate, requireAuth, authorize("FACULTY", "ADMIN", "SUPER_ADMIN"));

async function getAssignedStudentScope(userId: string, role?: string) {
  if (role === "ADMIN" || role === "SUPER_ADMIN") {
    return { isAdmin: true, regNumbers: null as string[] | null, subjectCodes: [] as string[] };
  }
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true },
  });
  const fm = user?.email
    ? await prisma.facultyMaster.findFirst({ where: { email: user.email } })
    : null;
  if (!fm) {
    return { isAdmin: false, regNumbers: [] as string[], subjectCodes: [] as string[] };
  }
  const allocs = await prisma.labAllocation.findMany({
    where: { facultyId: fm.id, isActive: true },
    include: { student: { select: { registrationNumber: true } } },
  });
  const regNumbers = Array.from(new Set(allocs.map((a) => a.student.registrationNumber)));
  const subjectCodes = Array.from(new Set(allocs.map((a) => a.subjectCode)));
  return { isAdmin: false, regNumbers, subjectCodes };
}

// GET /api/faculty/question-bank
router.get("/question-bank", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const scope = await getAssignedStudentScope(req.user!.id, req.user?.role);
    const subjectCode = (req.query.subjectCode as string) || undefined;
    const programs = await listLabPrograms({ subjectCode, includeDrafts: true });
    const filtered =
      scope.isAdmin || scope.subjectCodes.length === 0
        ? programs
        : programs.filter((p) => scope.subjectCodes.includes(p.subjectCode));
    res.json({ success: true, data: filtered });
  } catch (err) {
    next(err);
  }
});

// POST /api/faculty/question-bank
router.post("/question-bank", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const {
      title,
      description,
      subjectCode,
      difficulty,
      marks,
      maxMarks,
      supportedLanguages,
      evaluationMethod,
      evaluationTolerance,
      testCases,
      inputFormat,
      outputFormat,
      constraints,
      isPublished,
    } = req.body;
    if (!title?.trim() || !description?.trim()) {
      throw new ApiError("Title and description are required", 400);
    }
    const created = await createLabProgram({
      title,
      description,
      subjectCode,
      difficulty,
      marks: marks !== undefined ? Number(marks) : undefined,
      maxMarks: maxMarks !== undefined ? Number(maxMarks) : undefined,
      supportedLanguages,
      evaluationMethod,
      evaluationTolerance: evaluationTolerance !== undefined ? Number(evaluationTolerance) : undefined,
      testCases,
      inputFormat,
      outputFormat,
      constraints,
      isPublished: Boolean(isPublished),
      createdBy: req.user!.id,
    });
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/faculty/question-bank/:id
router.patch("/question-bank/:id", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const updated = await updateLabProgram(req.params.id, req.body);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/faculty/question-bank/:id
router.delete("/question-bank/:id", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await deleteLabProgram(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/lab-sessions
router.get("/lab-sessions", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const isFaculty = String(req.user?.role || "").toUpperCase() === "FACULTY";
    const where: any = {};
    if (isFaculty && req.user?.id) {
      const fp = await prisma.facultyProfile.findUnique({ where: { userId: req.user.id }, select: { id: true } });
      if (!fp) {
        res.json({ success: true, data: [] });
        return;
      }
      where.facultyId = fp.id;
    }
    const sessions = await prisma.labSchedule.findMany({
      where,
      include: {
        subject: { select: { name: true, code: true } },
        section: { select: { name: true, code: true } },
        faculty: { select: { user: { select: { fullName: true } } } },
        _count: { select: { labParticipants: true } },
      },
      orderBy: { scheduledStartAt: "desc" },
      take: 100,
    });
    res.json({
      success: true,
      data: sessions.map((s) => ({
        id: s.id,
        title: s.title,
        weekNumber: s.weekNumber,
        subject: s.subject?.name || "Lab",
        subjectCode: s.subject?.code || "",
        section: s.section?.code || s.section?.name || "All",
        group: s.groupName || "All",
        facultyName: s.faculty?.user?.fullName || "",
        status: s.status,
        startTime: s.scheduledStartAt
          ? new Date(s.scheduledStartAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" })
          : "—",
        scheduledStartAt: s.scheduledStartAt,
        scheduledEndAt: s.scheduledEndAt,
        endedAt: s.endedAt,
        eligibleStudents: s._count?.labParticipants ?? 0,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/submissions
router.get("/submissions", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const viewRaw = String(req.query.view || "submissions").toLowerCase();
    const view =
      viewRaw === "students" || viewRaw === "experiments" ? viewRaw : "submissions";
    const data = await listSubmissionsForReview({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      page: Number(req.query.page || 1),
      limit: Number(req.query.limit || 25),
      search: req.query.search ? String(req.query.search) : undefined,
      academicYear: req.query.academicYear ? String(req.query.academicYear) : undefined,
      year: req.query.year ? String(req.query.year) : undefined,
      semester: req.query.semester ? String(req.query.semester) : undefined,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      experimentId: req.query.experimentId ? String(req.query.experimentId) : undefined,
      language: req.query.language ? String(req.query.language) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      facultyReviewStatus: req.query.facultyReviewStatus
        ? String(req.query.facultyReviewStatus)
        : undefined,
      view,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/submissions/export
router.get("/submissions/export", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const fmt = String(req.query.format || "xlsx").toLowerCase() === "csv" ? "csv" : "xlsx";
    const result = await exportSubmissionsBuffer(
      {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        search: req.query.search ? String(req.query.search) : undefined,
        academicYear: req.query.academicYear ? String(req.query.academicYear) : undefined,
        year: req.query.year ? String(req.query.year) : undefined,
        semester: req.query.semester ? String(req.query.semester) : undefined,
        subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
        section: req.query.section ? String(req.query.section) : undefined,
        group: req.query.group ? String(req.query.group) : undefined,
        experimentId: req.query.experimentId ? String(req.query.experimentId) : undefined,
        language: req.query.language ? String(req.query.language) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        facultyReviewStatus: req.query.facultyReviewStatus
          ? String(req.query.facultyReviewStatus)
          : undefined,
      },
      fmt
    );
    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.send(result.buffer);
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/submissions/:submissionId
router.get("/submissions/:submissionId", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await getSubmissionReviewDetail(
      req.params.submissionId,
      req.user!.id,
      req.user!.role
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// POST /api/faculty/submissions/:submissionId/review
// Strictly restricted to assigned FACULTY (HOD gets 403).
router.post(
  "/submissions/:submissionId/review",
  authorize("FACULTY"),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const rawAction = String(req.body?.action || "").trim().toUpperCase();
      if (rawAction !== "APPROVE" && rawAction !== "REJECT") {
        throw new ApiError("Invalid action. Expected APPROVE or REJECT.", 400);
      }
      const data = await reviewSubmissionDecision(
        req.params.submissionId,
        req.user!.id,
        req.user!.role,
        {
          action: rawAction,
          remarks: req.body?.remarks ?? req.body?.reason,
          facultyMarks: req.body?.facultyMarks ?? req.body?.facultyAwardedMarks,
        }
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/faculty/attendance
router.get("/attendance", async (req: AuthRequest, res: Response, next: NextFunction) => {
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

// GET /api/faculty/attendance/export
router.get("/attendance/export", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const fmt = String(req.query.format || "xlsx").toLowerCase() === "csv" ? "csv" : "xlsx";
    const result = await exportAttendanceBuffer(
      {
        actorId: req.user!.id,
        actorRole: req.user!.role,
        subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
        section: req.query.section ? String(req.query.section) : undefined,
        group: req.query.group ? String(req.query.group) : undefined,
        status: req.query.status ? String(req.query.status) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
      },
      fmt
    );
    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.send(result.buffer);
  } catch (err) {
    next(err);
  }
});

// POST /api/faculty/attendance/mark
router.post(
  "/attendance/mark",
  authorize("FACULTY"),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const status = String(req.body?.status || "").toUpperCase();
      if (!["PRESENT", "ABSENT", "LATE", "EXCUSED"].includes(status)) {
        throw new ApiError("Invalid attendance status.", 400);
      }
      if (!req.body?.labScheduleId || !req.body?.registrationNumber || !req.body?.subjectCode) {
        throw new ApiError("labScheduleId, registrationNumber, and subjectCode are required.", 400);
      }
      const saved = await markStudentAttendance({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        registrationNumber: String(req.body.registrationNumber),
        subjectCode: String(req.body.subjectCode),
        labScheduleId: String(req.body.labScheduleId),
        status: status as any,
        reason: req.body?.reason ? String(req.body.reason) : undefined,
      });
      res.json({ success: true, data: saved });
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/faculty/marks
router.get("/marks", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const scope = await getAssignedStudentScope(req.user!.id, req.user?.role);
    const [scores, evaluatedSubs] = await Promise.all([
      prisma.labScore.findMany({
        include: {
          student: { include: { user: { select: { fullName: true, registrationNumber: true } } } },
          labSchedule: { select: { title: true, maxMarks: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 100,
      }),
      prisma.submission.findMany({
        where: {
          questionId: { not: null },
          ...(scope.isAdmin || !scope.regNumbers || scope.regNumbers.length === 0
            ? {}
            : { user: { registrationNumber: { in: scope.regNumbers } } }),
        },
        include: {
          user: { select: { fullName: true, registrationNumber: true } },
          question: { select: { title: true, maxMarks: true, marks: true } },
        },
        orderBy: { submittedAt: "desc" },
        take: 100,
      }),
    ]);

    const labRows = scores.map((s) => ({
      id: s.id,
      source: "LAB_SCORE",
      studentName: s.student?.user?.fullName || "Student",
      registrationNumber: s.student?.user?.registrationNumber || "-",
      sessionTitle: s.labSchedule?.title || "Lab",
      marksObtained: s.bestScore,
      maxMarks: s.labSchedule?.maxMarks ?? 100,
      status: "Evaluated",
      updatedAt: s.updatedAt,
    }));

    const subRows = evaluatedSubs.map((sub) => ({
      id: sub.id,
      source: "SUBMISSION",
      studentName: sub.user?.fullName || "Student",
      registrationNumber: sub.user?.registrationNumber || "-",
      sessionTitle: sub.question?.title || "Lab Program",
      marksObtained: Number(sub.obtainedMarks ?? sub.score ?? 0),
      maxMarks: Number(sub.question?.maxMarks ?? sub.question?.marks ?? 10),
      status: sub.status,
      updatedAt: sub.submittedAt,
    }));

    res.json({
      success: true,
      data: [...labRows, ...subRows],
    });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/faculty/marks/:id
router.patch("/marks/:id", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const rawMarks = req.body.marksObtained;
    if (rawMarks === undefined || rawMarks === null || String(rawMarks).trim() === "") {
      throw new ApiError("Marks value is required", 400);
    }
    const marksObtained = Number(rawMarks);
    if (!Number.isFinite(marksObtained) || marksObtained < 0) {
      throw new ApiError("Marks must be a non-negative number", 400);
    }
    const reason = req.body.reason ? String(req.body.reason).trim() : "";
    const scope = await getAssignedStudentScope(req.user!.id, req.user?.role);

    // 1. Check LabScore first
    const existingLabScore = await prisma.labScore.findUnique({
      where: { id: req.params.id },
      include: {
        student: { select: { registrationNumber: true, userId: true } },
        labSchedule: { select: { maxMarks: true } },
      },
    });

    if (existingLabScore) {
      const reg = existingLabScore.student?.registrationNumber;
      if (!scope.isAdmin && scope.regNumbers && reg && !scope.regNumbers.includes(reg)) {
        throw new ApiError("You are not authorized to edit marks for this student", 403);
      }
      const maxMarks = Number(existingLabScore.labSchedule?.maxMarks ?? 100);
      if (marksObtained > maxMarks) {
        throw new ApiError(`Marks (${marksObtained}) cannot exceed maximum marks (${maxMarks})`, 400);
      }
      if (existingLabScore.bestScore !== null && existingLabScore.bestScore !== undefined && existingLabScore.bestScore !== marksObtained && !reason) {
        throw new ApiError("Reason is required when modifying previously evaluated marks", 400);
      }

      const updated = await prisma.labScore.update({
        where: { id: existingLabScore.id },
        data: { bestScore: marksObtained },
      });
      await prisma.auditLog.create({
        data: {
          actorId: req.user!.id,
          action: "FACULTY_MARKS_UPDATED",
          resource: "LabScore",
          resourceId: existingLabScore.id,
          details: { previousMarks: existingLabScore.bestScore, updatedMarks: marksObtained, reason },
        },
      });
      await invalidateCachePrefix("hod:").catch(() => {});
      await invalidateCachePrefix("leaderboard:").catch(() => {});
      return res.json({ success: true, data: updated });
    }

    // 2. Otherwise check evaluated Submission
    const existingSub = await prisma.submission.findUnique({
      where: { id: req.params.id },
      include: {
        user: { select: { registrationNumber: true } },
        question: { select: { maxMarks: true, marks: true } },
      },
    });
    if (!existingSub) {
      throw new ApiError("Marks record not found", 404);
    }
    const subReg = existingSub.user?.registrationNumber;
    if (!scope.isAdmin && scope.regNumbers && subReg && !scope.regNumbers.includes(subReg)) {
      throw new ApiError("You are not authorized to edit marks for this student", 403);
    }
    const subMax = Number(existingSub.question?.maxMarks ?? existingSub.question?.marks ?? 10);
    if (marksObtained > subMax) {
      throw new ApiError(`Marks (${marksObtained}) cannot exceed maximum marks (${subMax})`, 400);
    }
    const prevMarks = Number(existingSub.obtainedMarks ?? existingSub.score ?? 0);
    if (prevMarks !== marksObtained && !reason) {
      throw new ApiError("Reason is required when modifying previously evaluated marks", 400);
    }

    // Preserve status (never mark a failed submission ACCEPTED) while updating obtainedMarks/score
    const updatedSub = await prisma.submission.update({
      where: { id: existingSub.id },
      data: {
        obtainedMarks: marksObtained,
        score: Math.round(marksObtained),
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.user!.id,
        action: "FACULTY_MARKS_UPDATED",
        resource: "Submission",
        resourceId: existingSub.id,
        details: { previousMarks: prevMarks, updatedMarks: marksObtained, reason },
      },
    });
    await invalidateCachePrefix("hod:").catch(() => {});
    await invalidateCachePrefix("leaderboard:").catch(() => {});
    return res.json({ success: true, data: updatedSub });
  } catch (err) {
    return next(err);
  }
});

// GET /api/faculty/violations
router.get("/violations", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const scope = await getAssignedStudentScope(req.user!.id, req.user?.role);
    if (!scope.isAdmin && (!scope.regNumbers || scope.regNumbers.length === 0)) {
      res.json({ success: true, data: [] });
      return;
    }
    const rows = await prisma.violation.findMany({
      where: scope.isAdmin
        ? {}
        : { student: { registrationNumber: { in: scope.regNumbers! } } },
      include: {
        student: {
          include: {
            user: { select: { fullName: true, registrationNumber: true, year: true, semester: true, section: true } },
          },
        },
        labSchedule: { select: { id: true, title: true, subject: { select: { code: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 150,
    });
    const regNos = Array.from(
      new Set(rows.map((v) => v.student?.user?.registrationNumber).filter((x): x is string => Boolean(x)))
    );
    const allocs = regNos.length
      ? await prisma.labAllocation.findMany({
          where: { isActive: true, student: { registrationNumber: { in: regNos } } },
          select: {
            subjectCode: true,
            section: true,
            group: true,
            student: { select: { registrationNumber: true } },
          },
        })
      : [];
    const allocByKey = new Map<string, { section: string | null; group: string | null }>();
    const hasAllocReg = new Set<string>();
    for (const a of allocs) {
      const r = a.student?.registrationNumber;
      if (!r) continue;
      hasAllocReg.add(r);
      allocByKey.set(`${r}:${(a.subjectCode || "").toUpperCase()}`, {
        section: a.section || null,
        group: a.group || null,
      });
    }

    res.json({
      success: true,
      data: rows.map((v) => {
        const regNo = v.student?.user?.registrationNumber || "";
        const subj = (v.labSchedule?.subject?.code || "").toUpperCase();
        const subjAlloc = regNo && subj ? allocByKey.get(`${regNo}:${subj}`) : undefined;
        return {
          id: v.id,
          attemptId: v.attemptId,
          studentName: v.student?.user?.fullName || "Student",
          registrationNumber: regNo || "-",
          year: v.student?.user?.year ?? null,
          semester: v.student?.user?.semester ?? null,
          section: subjAlloc?.section || v.student?.user?.section || null,
          group: subjAlloc?.group || v.student?.batch || null,
          subjectCode: v.labSchedule?.subject?.code || (v.contestId ? "CONTEST" : "PRACTICE"),
          sessionTitle: v.labSchedule?.title || (v.contestId ? "Coding Contest" : "Assessment"),
          requiresFacultyAssignment: regNo ? !hasAllocReg.has(regNo) : true,
          type: v.type,
          severity: v.severity,
          reviewStatus: v.reviewStatus,
          reviewNotes: v.reviewNotes,
          actionTaken: v.actionTaken,
          description: v.description,
          timestamp: v.timestamp,
          createdAt: v.createdAt,
        };
      }),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/live-monitoring
router.get("/live-monitoring", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const scope = await getAssignedStudentScope(req.user!.id, req.user?.role);
    const regFilter =
      scope.isAdmin || !scope.regNumbers || scope.regNumbers.length === 0
        ? {}
        : { registrationNumber: { in: scope.regNumbers } };

    const [participants, pendingEvals] = await Promise.all([
      prisma.labParticipant.findMany({
        where: {
          ...regFilter,
          labSchedule: { status: "ACTIVE" },
        },
        include: {
          student: { include: { user: { select: { fullName: true, registrationNumber: true } } } },
          labSchedule: { select: { id: true, title: true } },
        },
        orderBy: { updatedAt: "desc" },
      }),
      prisma.submission.count({
        where: {
          status: { in: ["QUEUED", "PROCESSING"] },
          ...(scope.isAdmin || !scope.regNumbers || scope.regNumbers.length === 0
            ? {}
            : { user: { registrationNumber: { in: scope.regNumbers } } }),
        },
      }),
    ]);

    const staleCutoff = Date.now() - 35_000;
    const active = participants.filter((p) => p.lastHeartbeatAt && p.lastHeartbeatAt.getTime() > staleCutoff && !p.isSuspended).length;
    const disconnected = participants.filter((p) => !p.lastHeartbeatAt || p.lastHeartbeatAt.getTime() <= staleCutoff).length;
    const withWarnings = participants.filter((p) => p.violationCount > 0 && !p.isSuspended).length;
    const locked = participants.filter((p) => p.isSuspended).length;
    const submitted = participants.filter((p) => p.status === "COMPLETED" || Boolean(p.autoSubmittedAt)).length;

    res.json({
      success: true,
      data: {
        summary: {
          totalAssigned: scope.regNumbers?.length || participants.length,
          active,
          coding: active,
          submitted,
          withWarnings,
          locked,
          disconnected,
          pendingEvaluations: pendingEvals,
        },
        participants: participants.map((p) => ({
          id: p.id,
          registrationNumber: p.registrationNumber,
          studentName: p.student?.user?.fullName || p.registrationNumber,
          sessionTitle: p.labSchedule?.title || "Active Lab",
          status: p.status,
          violationCount: p.violationCount,
          isSuspended: p.isSuspended,
          suspensionReason: p.suspensionReason,
          isOnline: Boolean(p.lastHeartbeatAt && p.lastHeartbeatAt.getTime() > staleCutoff),
          lastHeartbeatAt: p.lastHeartbeatAt,
        })),
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/plagiarism/:questionId
router.get("/plagiarism/:questionId", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await analyzeSubmissionSimilarity(req.params.questionId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/feedback
router.get("/feedback", async (_req: AuthRequest, res: Response, next: NextFunction) => {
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

// GET /api/faculty/dashboard
router.get("/dashboard", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await getFacultyDashboard(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/students
router.get("/students", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await getFacultyStudents(req.user!.id, {
      search: (req.query.search as string) || undefined,
      subjectCode: (req.query.subjectCode as string) || undefined,
      group: (req.query.group as string) || undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 50,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/leaderboard
router.get("/leaderboard", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const scope = await getAssignedStudentScope(req.user!.id, req.user?.role);
    const whereUser =
      scope.isAdmin || !scope.regNumbers
        ? { role: "STUDENT" as const, deletedAt: null }
        : { role: "STUDENT" as const, deletedAt: null, registrationNumber: { in: scope.regNumbers } };
    const students = await prisma.user.findMany({
      where: whereUser,
      select: {
        id: true,
        registrationNumber: true,
        fullName: true,
        section: true,
        submissions: {
          select: { status: true, score: true },
        },
      },
      take: 100,
    });
    const ranked = students
      .map((s) => {
        const accepted = s.submissions.filter((sub) => sub.status === "ACCEPTED").length;
        const totalMarks = s.submissions.reduce((acc, sub) => acc + (sub.score || 0), 0);
        return {
          id: s.id,
          registrationNumber: s.registrationNumber,
          fullName: s.fullName,
          section: s.section,
          solvedCount: accepted,
          totalSubmissions: s.submissions.length,
          totalMarks: Math.round(totalMarks * 100) / 100,
        };
      })
      .sort((a, b) => b.totalMarks - a.totalMarks || b.solvedCount - a.solvedCount);
    res.json({ success: true, data: ranked });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/reports
router.get("/reports", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const scope = await getAssignedStudentScope(req.user!.id, req.user?.role);
    const subWhere =
      scope.isAdmin || !scope.regNumbers
        ? {}
        : { user: { registrationNumber: { in: scope.regNumbers } } };
    const [totalSubmissions, acceptedSubmissions] = await Promise.all([
      prisma.submission.count({ where: subWhere }),
      prisma.submission.count({ where: { ...subWhere, status: "ACCEPTED" } }),
    ]);
    const acceptanceRate = totalSubmissions > 0 ? Math.round((acceptedSubmissions / totalSubmissions) * 100) : 0;
    res.json({
      success: true,
      data: {
        totalSubmissions,
        acceptedSubmissions,
        acceptanceRate,
        assignedStudents: scope.regNumbers ? scope.regNumbers.length : await prisma.studentMaster.count(),
      },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
