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
router.get("/lab-sessions", async (_req: AuthRequest, res: Response, next: NextFunction) => {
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
        group: "All",
        status: s.status,
        scheduledStartAt: s.scheduledStartAt,
        scheduledEndAt: s.scheduledEndAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/submissions
router.get("/submissions", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const scope = await getAssignedStudentScope(req.user!.id, req.user?.role);
    if (scope.regNumbers !== null && scope.regNumbers.length === 0) {
      res.json({ success: true, data: [] });
      return;
    }
    const submissions = await prisma.submission.findMany({
      where:
        scope.regNumbers !== null
          ? { user: { registrationNumber: { in: scope.regNumbers } } }
          : undefined,
      include: {
        user: { select: { fullName: true, registrationNumber: true, email: true } },
        problem: { select: { title: true } },
      },
      orderBy: { submittedAt: "desc" },
      take: 50,
    });
    res.json({
      success: true,
      data: submissions.map((s) => ({
        id: s.id,
        studentName: s.user.fullName,
        registrationNumber: s.user.registrationNumber,
        problemTitle: s.problem?.title || "Practice Sandbox",
        language: s.language,
        status: s.status,
        executionTimeMs: s.executionTime,
        createdAt: s.submittedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/attendance
router.get("/attendance", async (_req: AuthRequest, res: Response, next: NextFunction) => {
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
    const marksObtained = Number(req.body.marksObtained);
    if (Number.isNaN(marksObtained) || marksObtained < 0) {
      throw new ApiError("Invalid marks value", 400);
    }
    const updated = await prisma.labScore.update({
      where: { id: req.params.id },
      data: { bestScore: marksObtained },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.user!.id,
        action: "FACULTY_MARKS_UPDATED",
        resource: "LabScore",
        resourceId: req.params.id,
        details: { bestScore: marksObtained },
      },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

// GET /api/faculty/violations
router.get("/violations", async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const rows = await prisma.violation.findMany({
      include: {
        student: { include: { user: { select: { fullName: true, registrationNumber: true } } } },
        labSchedule: { select: { title: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    res.json({
      success: true,
      data: rows.map((v) => ({
        id: v.id,
        studentName: v.student?.user?.fullName || "Student",
        registrationNumber: v.student?.user?.registrationNumber || "-",
        sessionTitle: v.labSchedule?.title || "Assessment",
        type: v.type,
        description: v.description,
        createdAt: v.createdAt,
      })),
    });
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

export default router;
