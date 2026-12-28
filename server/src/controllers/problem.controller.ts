import { Request, Response, NextFunction } from "express";
import * as problemService from "../services/problem.service";
import {
  createProblemSchema,
  updateProblemSchema,
  listProblemsSchema,
} from "../validators/problem.validator";
import { ApiError } from "../middleware/error";
import { AuthRequest } from "../middleware/auth";
import { prisma } from "../lib/prisma";

export async function createProblem(req: Request, res: Response, next: NextFunction) {
  try {
    const data = createProblemSchema.parse(req.body);
    const authReq = req as AuthRequest;
    const problem = await problemService.createProblem({ ...data, createdBy: authReq.user?.id });
    res.status(201).json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function updateProblem(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const data = updateProblemSchema.parse(req.body);
    const problem = await problemService.updateProblem(problemId, data);
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function publishProblem(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const authReq = req as AuthRequest;
    const problem = await problemService.publishProblem(problemId, authReq.user!.id);
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function approveProblem(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const authReq = req as AuthRequest;
    const problem = await problemService.approveProblem(problemId, authReq.user!.id);
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function getProblemForStudent(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const authReq = req as AuthRequest;
    try {
      const problem = await problemService.getProblemForStudent(problemId);
      res.json({ success: true, data: problem });
      return;
    } catch {
      // Fall back to published Question records (ML / CNS Lab questions)
      const q = await prisma.question.findUnique({
        where: { id: problemId },
        include: {
          subject: { select: { id: true, code: true, name: true } },
          testCases: {
            where: { isHidden: false },
            orderBy: { orderIndex: "asc" },
          },
        },
      });
      const isStaff = authReq.user?.role === "FACULTY" || authReq.user?.role === "ADMIN" || authReq.user?.role === "SUPER_ADMIN";
      if (!q || (!q.isPublished && !isStaff)) {
        throw new ApiError("Question not found", 404);
      }
      if (!isStaff && authReq.user?.role === "STUDENT" && q.subject?.code) {
        const u = await prisma.user.findUnique({
          where: { id: authReq.user.id },
          select: { registrationNumber: true },
        });
        const master = u?.registrationNumber
          ? await prisma.studentMaster.findUnique({
              where: { registrationNumber: u.registrationNumber },
              select: {
                allocations: {
                  where: {
                    isActive: true,
                    subjectCode: { equals: q.subject.code, mode: "insensitive" },
                  },
                  select: { id: true },
                },
              },
            })
          : null;
        if (!master || master.allocations.length === 0) {
          throw new ApiError(
            `Access denied: You are not allocated to ${q.subject.code.toUpperCase()} laboratory.`,
            403
          );
        }
      }
      const publicTestCases = q.testCases.map((tc) => ({
        id: tc.id,
        input: tc.input ?? "",
        expectedOutput: tc.expectedOutput ?? "",
        explanation: tc.explanation ?? null,
        marks: Number(tc.marks) || tc.scoreWeight,
        isSample: tc.isSample,
      }));
      res.json({
        success: true,
        data: {
          id: q.id,
          title: q.title,
          slug: q.id,
          difficulty: q.difficulty,
          description: q.description,
          inputFormat: q.inputFormat,
          outputFormat: q.outputFormat,
          constraints: q.constraints,
          marks: Number(q.maxMarks ?? q.marks),
          maxMarks: Number(q.maxMarks ?? q.marks),
          points: Number(q.maxMarks ?? q.marks),
          supportedLanguages: q.supportedLanguages,
          evaluationMethod: q.evaluationMethod,
          category: q.subject?.name || "Laboratory",
          subjectCode: q.subject?.code || null,
          subjectName: q.subject?.name || null,
          // starterCode/reference solutions are never returned to students.
          testCases: publicTestCases,
          isPublished: q.isPublished,
        },
      });
    }
  } catch (err) {
    next(err);
  }
}

export async function getProblemFull(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const authReq = req as AuthRequest;
    const problem = await problemService.getProblemFull(problemId, authReq.user?.role || "STUDENT");
    res.json({ success: true, data: problem });
  } catch (err) {
    next(err);
  }
}

export async function listProblems(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as AuthRequest;
    const userId = authReq.user?.id;
    const filter = listProblemsSchema.parse(req.query);
    const subjectCode = req.query.subjectCode ? String(req.query.subjectCode).toUpperCase() : "";
    const statusFilter = req.query.status ? String(req.query.status).toLowerCase() : "";

    const [probResult, questions] = await Promise.all([
      problemService.listProblems({ ...filter, page: 1, limit: 200 }),
      prisma.question.findMany({
        where: {
          isPublished: true,
          ...(filter.difficulty ? { difficulty: filter.difficulty as any } : {}),
          ...(subjectCode ? { subject: { code: subjectCode } } : {}),
          ...(filter.search
            ? {
                OR: [
                  { title: { contains: filter.search, mode: "insensitive" } },
                  { description: { contains: filter.search, mode: "insensitive" } },
                ],
              }
            : {}),
        },
        include: {
          subject: { select: { code: true, name: true } },
        },
        orderBy: { createdAt: "asc" },
      }),
    ]);

    // Compute real submission stats per problem/question (covering both problemId and questionId)
    const [userSubs, studentProfile, totalSubsByProb, acceptedSubsByProb, totalSubsByQ, acceptedSubsByQ] =
      await Promise.all([
        userId
          ? prisma.submission.findMany({
              where: { userId },
              select: { problemId: true, questionId: true, status: true },
            })
          : Promise.resolve([]),
        userId
          ? prisma.studentProfile.findUnique({ where: { userId }, select: { id: true } })
          : Promise.resolve(null),
        prisma.submission.groupBy({ by: ["problemId"], where: { problemId: { not: null } }, _count: { id: true } }),
        prisma.submission.groupBy({
          by: ["problemId"],
          where: { problemId: { not: null }, status: "ACCEPTED" },
          _count: { id: true },
        }),
        prisma.submission.groupBy({ by: ["questionId"], where: { questionId: { not: null } }, _count: { id: true } }),
        prisma.submission.groupBy({
          by: ["questionId"],
          where: { questionId: { not: null }, status: "ACCEPTED" },
          _count: { id: true },
        }),
      ]);

    const bookmarkedSet = new Set<string>();
    if (studentProfile) {
      const bms = await prisma.practiceProgress.findMany({
        where: { studentId: studentProfile.id, bookmarked: true },
        select: { problemId: true },
      });
      for (const b of bms) bookmarkedSet.add(b.problemId);
    }

    const solvedSet = new Set<string>();
    const attemptedSet = new Set<string>();
    for (const s of userSubs) {
      const target = s.questionId || s.problemId;
      if (!target) continue;
      attemptedSet.add(target);
      if (s.status === "ACCEPTED") solvedSet.add(target);
    }

    const totalMap = new Map<string, number>();
    const accMap = new Map<string, number>();
    for (const r of totalSubsByProb) if (r.problemId) totalMap.set(r.problemId, (totalMap.get(r.problemId) || 0) + r._count.id);
    for (const r of totalSubsByQ) if (r.questionId) totalMap.set(r.questionId, (totalMap.get(r.questionId) || 0) + r._count.id);
    for (const r of acceptedSubsByProb) if (r.problemId) accMap.set(r.problemId, (accMap.get(r.problemId) || 0) + r._count.id);
    for (const r of acceptedSubsByQ) if (r.questionId) accMap.set(r.questionId, (accMap.get(r.questionId) || 0) + r._count.id);

    const mappedProblems = (probResult.problems || []).map((p: any) => {
      const totalS = totalMap.get(p.id) || 0;
      const accS = accMap.get(p.id) || 0;
      return {
        id: p.id,
        title: p.title,
        difficulty: p.difficulty,
        points: p.marks || 100,
        marks: p.marks || 100,
        category: "Practice",
        subjectCode: "PRACTICE",
        subjectName: "Practice",
        acceptanceRate: totalS > 0 ? Math.round((accS / totalS) * 100) : null,
        totalSubmissions: totalS,
        bookmarked: bookmarkedSet.has(p.id),
        userStatus: solvedSet.has(p.id) ? "SOLVED" : attemptedSet.has(p.id) ? "ATTEMPTED" : "UNSOLVED",
      };
    });

    const mappedQuestions = questions.map((q) => {
      const totalS = totalMap.get(q.id) || 0;
      const accS = accMap.get(q.id) || 0;
      return {
        id: q.id,
        title: q.title,
        difficulty: q.difficulty,
        points: q.marks,
        marks: q.marks,
        category: q.subject?.name || "Laboratory",
        subjectCode: q.subject?.code || "GENERAL",
        subjectName: q.subject?.name || "General",
        acceptanceRate: totalS > 0 ? Math.round((accS / totalS) * 100) : null,
        totalSubmissions: totalS,
        bookmarked: bookmarkedSet.has(q.id),
        userStatus: solvedSet.has(q.id) ? "SOLVED" : attemptedSet.has(q.id) ? "ATTEMPTED" : "UNSOLVED",
      };
    });

    const allCombined = subjectCode ? mappedQuestions : [...mappedQuestions, ...mappedProblems];
    const stats = {
      totalQuestions: allCombined.length,
      solvedQuestions: allCombined.filter((i) => i.userStatus === "SOLVED").length,
      attemptedQuestions: allCombined.filter((i) => i.userStatus === "ATTEMPTED").length,
      totalMarks: allCombined.reduce((s, i) => s + (Number(i.marks) || 0), 0),
      earnedMarks: allCombined
        .filter((i) => i.userStatus === "SOLVED")
        .reduce((s, i) => s + (Number(i.marks) || 0), 0),
    };

    let combined = allCombined;
    if (statusFilter === "solved") {
      combined = combined.filter((item) => item.userStatus === "SOLVED");
    } else if (statusFilter === "attempted") {
      combined = combined.filter((item) => item.userStatus === "ATTEMPTED");
    } else if (statusFilter === "unsolved") {
      combined = combined.filter((item) => item.userStatus === "UNSOLVED");
    } else if (statusFilter === "bookmarked") {
      combined = combined.filter((item) => item.bookmarked);
    }

    const page = filter.page ?? 1;
    const limit = filter.limit ?? 20;
    const total = combined.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const offset = (page - 1) * limit;
    const paged = combined.slice(offset, offset + limit).map((item, idx) => ({
      ...item,
      questionNumber: offset + idx + 1,
    }));

    res.json({
      success: true,
      data: { problems: paged, total, page, totalPages, stats },
    });
  } catch (err) {
    next(err);
  }
}

export async function addTestCase(req: Request, res: Response, next: NextFunction) {
  try {
    const { problemId } = req.params;
    const data = req.body;
    const testCase = await problemService.addTestCase(problemId, data);
    res.status(201).json({ success: true, data: testCase });
  } catch (err) {
    next(err);
  }
}
