import { Router, Response, NextFunction } from "express";
import { authenticate, requireAuth, authorize, AuthRequest } from "../middleware/auth";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import {
  createCommunityQuestion,
  updateCommunityQuestion,
  submitCommunityQuestion,
  validateQuestionReferenceSolution,
  reviewCommunityQuestion,
  getMyContributions,
  getHodQuestionBankOverview,
} from "../services/communityQuestion.service";

const router = Router();
router.use(authenticate, requireAuth);

// Student & Faculty: My Contributions
router.get("/mine", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await getMyContributions(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Create draft question (Student, Faculty, HOD)
router.post("/", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await createCommunityQuestion(req.user!.id, req.user!.role, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Edit draft / changes-requested question
router.put("/:id", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await updateCommunityQuestion(
      req.user!.id,
      req.user!.role,
      req.params.id,
      req.body || {}
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Validate private reference solution against configured test cases via E2B
router.post("/:id/validate", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const q = await prisma.question.findUnique({
      where: { id: req.params.id },
      select: { createdBy: true },
    });
    if (!q) throw new ApiError("Question not found", 404);
    const upperRole = String(req.user!.role).toUpperCase();
    if (upperRole !== "ADMIN" && upperRole !== "SUPER_ADMIN" && q.createdBy !== req.user!.id) {
      throw new ApiError("Unauthorized", 403);
    }
    const data = await validateQuestionReferenceSolution(req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// Submit: Student -> PENDING_REVIEW; Faculty/HOD -> PUBLISHED
router.post("/:id/submit", async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await submitCommunityQuestion(req.user!.id, req.user!.role, req.params.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});

// HOD Question Bank overview & analytics
router.get(
  "/hod/overview",
  authorize("ADMIN", "SUPER_ADMIN"),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const data = await getHodQuestionBankOverview({
        status: req.query.status ? String(req.query.status) : undefined,
        difficulty: req.query.difficulty ? String(req.query.difficulty) : undefined,
        topic: req.query.topic ? String(req.query.topic) : undefined,
        search: req.query.search ? String(req.query.search) : undefined,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

// HOD single-question inspection (includes private reference solution & hidden test cases)
router.get(
  "/hod/:id",
  authorize("ADMIN", "SUPER_ADMIN"),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const q = await prisma.question.findUnique({
        where: { id: req.params.id },
        include: { testCases: { orderBy: { orderIndex: "asc" } } },
      });
      if (!q) throw new ApiError("Question not found", 404);
      res.json({ success: true, data: q });
    } catch (err) {
      next(err);
    }
  }
);

// HOD review action (APPROVE | REQUEST_CHANGES | REJECT | ARCHIVE)
router.post(
  "/hod/:id/review",
  authorize("ADMIN", "SUPER_ADMIN"),
  async (req: AuthRequest, res: Response, next: NextFunction) => {
    try {
      const data = await reviewCommunityQuestion(req.user!.id, req.params.id, req.body || {});
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
