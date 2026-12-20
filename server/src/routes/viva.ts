import { Router } from "express";
import { authenticate, requireAuth, authorize } from "../middleware/auth";
import {
  listVivaConfigurationsHandler,
  upsertVivaConfigurationHandler,
  getVivaSessionHandler,
  generateVivaQuestionsHandler,
  submitVivaAnswerHandler,
  submitVivaSessionHandler,
  evaluateVivaSessionHandler,
  overrideVivaMarksHandler,
  getVivaEvaluationReviewHandler,
  listVivaSessionsReviewHandler,
} from "../controllers/viva.controller";

const router = Router();

// All viva routes require authentication
router.use(authenticate, requireAuth);

// Faculty: manage viva configuration for a lab program
router.get(
  "/viva/configurations",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  listVivaConfigurationsHandler
);
router.post(
  "/viva/configurations",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  upsertVivaConfigurationHandler
);

// Student: get/create viva session for a lab program question
router.get(
  "/viva/session",
  authorize("STUDENT"),
  getVivaSessionHandler
);

// Faculty/AI: generate viva questions (based on student code)
router.post(
  "/viva/session/:sessionId/questions",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  generateVivaQuestionsHandler
);

// Student: submit answer to a viva question
router.post(
  "/viva/session/:sessionId/question/:questionId/answer",
  authorize("STUDENT"),
  submitVivaAnswerHandler
);

// Student: submit the viva session
router.post(
  "/viva/session/:sessionId/submit",
  authorize("STUDENT"),
  submitVivaSessionHandler
);

// Faculty: evaluate a submitted viva session
router.post(
  "/viva/session/:sessionId/evaluate",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  evaluateVivaSessionHandler
);

// Faculty: override viva marks
router.post(
  "/viva/session/:sessionId/override-marks",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  overrideVivaMarksHandler
);

// Faculty: review a viva evaluation
router.get(
  "/viva/session/:sessionId/evaluation",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  getVivaEvaluationReviewHandler
);

// Faculty/HOD: list viva sessions for review
router.get(
  "/viva/sessions/review",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  listVivaSessionsReviewHandler
);

export default router;
