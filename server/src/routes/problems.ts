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

// Public / student view of published problems
router.get("/", listProblems);
router.get("/:problemId", getProblemForStudent);

// Authenticated / organizer routes
router.use(authenticate, requireAuth);

router.post("/", authorize("SUPER_ADMIN", "CLUB_MEMBER"), createProblem);
router.put("/:problemId", authorize("SUPER_ADMIN", "CLUB_MEMBER"), updateProblem);
router.post("/:problemId/publish", authorize("SUPER_ADMIN", "CLUB_MEMBER"), publishProblem);
router.post("/:problemId/approve", authorize("SUPER_ADMIN"), approveProblem);
router.get("/:problemId/full", authorize("SUPER_ADMIN", "CLUB_MEMBER"), getProblemFull);
router.post("/:problemId/test-cases", authorize("SUPER_ADMIN", "CLUB_MEMBER"), addTestCase);

export default router;
