import { Router } from "express";
import {
  createProblem,
  updateProblem,
  publishProblem,
  approveProblem,
  getProblemForStudent,
  getProblemFull,
  listProblems,
  addTestCase,
} from "../controllers/problem.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

// Public / student view of published problems (optional auth populates user progress)
router.get("/", authenticate, listProblems);
router.get("/:problemId", authenticate, getProblemForStudent);

// Authenticated / organizer routes
router.use(authenticate, requireAuth);

router.post("/", authorize("ADMIN", "SUPER_ADMIN", "FACULTY", "CLUB_MEMBER"), createProblem);
router.put("/:problemId", authorize("ADMIN", "SUPER_ADMIN", "FACULTY", "CLUB_MEMBER"), updateProblem);
router.post("/:problemId/publish", authorize("ADMIN", "SUPER_ADMIN", "FACULTY", "CLUB_MEMBER"), publishProblem);
router.post("/:problemId/approve", authorize("ADMIN", "SUPER_ADMIN"), approveProblem);
router.get("/:problemId/full", authorize("ADMIN", "SUPER_ADMIN", "FACULTY", "CLUB_MEMBER"), getProblemFull);
router.post("/:problemId/test-cases", authorize("ADMIN", "SUPER_ADMIN", "FACULTY", "CLUB_MEMBER"), addTestCase);

export default router;
