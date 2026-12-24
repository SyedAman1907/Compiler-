import { Response, NextFunction } from "express";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { AuthRequest } from "../middleware/auth";

function slugify(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 60) +
    "-" +
    Date.now().toString(36)
  );
}

export async function createAdminContest(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const {
      title,
      description,
      difficulty = "MEDIUM",
      academicYearId,
      registrationEndAt,
      contestStartAt,
      contestEndAt,
      durationMinutes,
      marks = 100,
      scoringMethod = "marks",
      questionCount,
      autoSelectQuestions = false,
      eligibleSections = [],
      eligibleGroups = [],
      eligibleYears = [],
      eligibleSemesters = [],
      permittedLanguages = ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      antiCheatingEnabled = true,
      requireFullscreen = true,
    } = req.body || {};

    if (!title || String(title).trim().length < 3) {
      throw new ApiError("Contest title (min 3 characters) is required.", 400);
    }

    const normalizedDiff = ["EASY", "MEDIUM", "HARD"].includes(String(difficulty).toUpperCase())
      ? (String(difficulty).toUpperCase() as any)
      : "MEDIUM";

    const contest = await prisma.contest.create({
      data: {
        title: String(title).trim(),
        slug: slugify(String(title)),
        description: description ? String(description).trim() : null,
        difficulty: normalizedDiff,
        status: "DRAFT",
        organizerId: req.user?.id,
        contestLeadId: req.user?.id,
        academicYearId: academicYearId || null,
        marks: Number(marks) || 100,
        scoringMethod: String(scoringMethod || "marks"),
        questionCount: questionCount ? Number(questionCount) : null,
        durationMinutes: durationMinutes ? Number(durationMinutes) : null,
        registrationEndAt: registrationEndAt ? new Date(registrationEndAt) : null,
        contestStartAt: contestStartAt ? new Date(contestStartAt) : null,
        contestEndAt: contestEndAt ? new Date(contestEndAt) : null,
        eligibleSections: Array.isArray(eligibleSections) ? eligibleSections.map(String) : [],
        eligibleGroups: Array.isArray(eligibleGroups) ? eligibleGroups.map(String) : [],
        eligibleYears: Array.isArray(eligibleYears) ? eligibleYears.map(Number).filter(Boolean) : [],
        eligibleSemesters: Array.isArray(eligibleSemesters) ? eligibleSemesters.map(Number).filter(Boolean) : [],
        permittedLanguages: Array.isArray(permittedLanguages) ? permittedLanguages.map(String) : [],
        antiCheatingEnabled: Boolean(antiCheatingEnabled),
        requireFullscreen: Boolean(requireFullscreen),
      },
    });

    if (autoSelectQuestions && questionCount && Number(questionCount) > 0) {
      const pool = await prisma.question.findMany({
        where: {
          difficulty: normalizedDiff,
          isApproved: true,
          isPublished: true,
        },
        select: { id: true, marks: true },
        take: Number(questionCount),
        orderBy: { createdAt: "desc" },
      });
      if (pool.length > 0) {
        const perQMarks = Math.max(1, Math.round((Number(marks) || 100) / pool.length));
        await prisma.contestQuestion.createMany({
          data: pool.map((q, idx) => ({
            contestId: contest.id,
            questionId: q.id,
            order: idx + 1,
            marks: perQMarks,
          })),
          skipDuplicates: true,
        });
      }
    }

    res.status(201).json({ success: true, data: contest });
  } catch (err) {
    next(err);
  }
}

export async function updateAdminContest(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const existing = await prisma.contest.findUnique({ where: { id: contestId } });
    if (!existing) throw new ApiError("Contest not found", 404);

    const {
      title,
      description,
      difficulty,
      academicYearId,
      registrationEndAt,
      contestStartAt,
      contestEndAt,
      durationMinutes,
      marks,
      scoringMethod,
      questionCount,
      eligibleSections,
      eligibleGroups,
      eligibleYears,
      eligibleSemesters,
      permittedLanguages,
      antiCheatingEnabled,
      requireFullscreen,
    } = req.body || {};

    const updated = await prisma.contest.update({
      where: { id: contestId },
      data: {
        ...(title !== undefined ? { title: String(title).trim() } : {}),
        ...(description !== undefined ? { description: String(description).trim() } : {}),
        ...(difficulty !== undefined ? { difficulty: String(difficulty).toUpperCase() as any } : {}),
        ...(academicYearId !== undefined ? { academicYearId: academicYearId || null } : {}),
        ...(registrationEndAt !== undefined
          ? { registrationEndAt: registrationEndAt ? new Date(registrationEndAt) : null }
          : {}),
        ...(contestStartAt !== undefined
          ? { contestStartAt: contestStartAt ? new Date(contestStartAt) : null }
          : {}),
        ...(contestEndAt !== undefined
          ? { contestEndAt: contestEndAt ? new Date(contestEndAt) : null }
          : {}),
        ...(durationMinutes !== undefined
          ? { durationMinutes: durationMinutes ? Number(durationMinutes) : null }
          : {}),
        ...(marks !== undefined ? { marks: Number(marks) || 100 } : {}),
        ...(scoringMethod !== undefined ? { scoringMethod: String(scoringMethod) } : {}),
        ...(questionCount !== undefined ? { questionCount: questionCount ? Number(questionCount) : null } : {}),
        ...(Array.isArray(eligibleSections) ? { eligibleSections: eligibleSections.map(String) } : {}),
        ...(Array.isArray(eligibleGroups) ? { eligibleGroups: eligibleGroups.map(String) } : {}),
        ...(Array.isArray(eligibleYears)
          ? { eligibleYears: eligibleYears.map(Number).filter(Boolean) }
          : {}),
        ...(Array.isArray(eligibleSemesters)
          ? { eligibleSemesters: eligibleSemesters.map(Number).filter(Boolean) }
          : {}),
        ...(Array.isArray(permittedLanguages) ? { permittedLanguages: permittedLanguages.map(String) } : {}),
        ...(antiCheatingEnabled !== undefined ? { antiCheatingEnabled: Boolean(antiCheatingEnabled) } : {}),
        ...(requireFullscreen !== undefined ? { requireFullscreen: Boolean(requireFullscreen) } : {}),
      },
    });

    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function publishAdminContest(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const existing = await prisma.contest.findUnique({ where: { id: contestId } });
    if (!existing) throw new ApiError("Contest not found", 404);

    const now = new Date();
    const isLiveNow =
      existing.contestStartAt &&
      existing.contestStartAt <= now &&
      (!existing.contestEndAt || existing.contestEndAt > now);

    const updated = await prisma.contest.update({
      where: { id: contestId },
      data: {
        status: isLiveNow ? "LIVE" : "UPCOMING",
      },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function startAdminContest(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const existing = await prisma.contest.findUnique({ where: { id: req.params.contestId } });
    if (!existing) throw new ApiError("Contest not found", 404);
    const updated = await prisma.contest.update({
      where: { id: existing.id },
      data: { status: "LIVE", contestStartAt: existing.contestStartAt || new Date() },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function completeAdminContest(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const existing = await prisma.contest.findUnique({ where: { id: req.params.contestId } });
    if (!existing) throw new ApiError("Contest not found", 404);
    const updated = await prisma.contest.update({
      where: { id: existing.id },
      data: { status: "COMPLETED", contestEndAt: existing.contestEndAt || new Date() },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function cancelAdminContest(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const existing = await prisma.contest.findUnique({ where: { id: contestId } });
    if (!existing) throw new ApiError("Contest not found", 404);

    const updated = await prisma.contest.update({
      where: { id: contestId },
      data: { status: "CANCELLED" },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function getAdminContestDetails(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const contest = await prisma.contest.findUnique({ where: { id: contestId } });
    if (!contest) throw new ApiError("Contest not found", 404);

    const [questions, participants, submissions, availableQuestions] = await Promise.all([
      prisma.contestQuestion.findMany({
        where: { contestId },
        orderBy: { orderIndex: "asc" },
        include: {
          question: { select: { id: true, title: true, difficulty: true, marks: true } },
        },
      }),
      prisma.contestParticipant.findMany({
        where: { contestId },
        orderBy: [{ score: "desc" }, { registeredAt: "asc" }],
        include: {
          student: {
            select: {
              id: true,
              registrationNumber: true,
              section: true,
              user: { select: { fullName: true } },
            },
          },
        },
      }),
      prisma.submission.findMany({
        where: { contestId },
        take: 100,
        orderBy: { submittedAt: "desc" },
        select: {
          id: true,
          userId: true,
          language: true,
          status: true,
          score: true,
          submittedAt: true,
          user: { select: { fullName: true, registrationNumber: true } },
        },
      }),
      prisma.question.findMany({
        where: { isPublished: true },
        take: 100,
        orderBy: { createdAt: "desc" },
        select: { id: true, title: true, difficulty: true, marks: true },
      }),
    ]);

    res.json({
      success: true,
      data: {
        contest,
        questions,
        participants: participants.map((p) => ({
          ...p,
          student: {
            ...p.student,
            fullName: p.student.user?.fullName || p.student.registrationNumber,
          },
        })),
        submissions: submissions.map((s) => ({
          ...s,
          createdAt: s.submittedAt,
        })),
        leaderboard: participants.map((p, idx) => ({
          rank: idx + 1,
          registrationNumber: p.student.registrationNumber,
          fullName: p.student.user?.fullName || p.student.registrationNumber,
          section: p.student.section,
          score: p.score,
          problemsSolved: p.problemsSolved,
        })),
        availableQuestions,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function addQuestionToAdminContest(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const { questionId, marks } = req.body || {};
    if (!questionId) throw new ApiError("questionId is required", 400);

    const question = await prisma.question.findUnique({ where: { id: String(questionId) } });
    if (!question) throw new ApiError("Question not found", 404);

    const count = await prisma.contestQuestion.count({ where: { contestId } });
    const entry = await prisma.contestQuestion.upsert({
      where: { contestId_questionId: { contestId, questionId: question.id } },
      create: {
        contestId,
        questionId: question.id,
        orderIndex: count,
        marks: marks ? Number(marks) : question.marks,
      },
      update: {
        marks: marks ? Number(marks) : question.marks,
      },
    });

    res.status(201).json({ success: true, data: entry });
  } catch (err) {
    next(err);
  }
}

export async function assignEligibleStudentsToContest(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { contestId } = req.params;
    const { section, labGroup, registrationNumbers } = req.body || {};

    const where: any = {};
    if (section) where.section = String(section).trim().toUpperCase();
    if (labGroup) where.labGroup = String(labGroup).trim().toUpperCase();
    if (Array.isArray(registrationNumbers) && registrationNumbers.length > 0) {
      where.registrationNumber = {
        in: registrationNumbers.map((r: string) => String(r).trim().toUpperCase()),
      };
    }

    const students = await prisma.studentProfile.findMany({
      where,
      select: { id: true },
    });
    if (students.length === 0) {
      throw new ApiError("No matching students found to assign.", 404);
    }

    let added = 0;
    for (const st of students) {
      await prisma.contestParticipant.upsert({
        where: { contestId_studentId: { contestId, studentId: st.id } },
        create: { contestId, studentId: st.id },
        update: {},
      });
      added++;
    }

    res.json({ success: true, data: { assignedCount: added } });
  } catch (err) {
    next(err);
  }
}
