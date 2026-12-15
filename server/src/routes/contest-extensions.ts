import { Router } from "express";
import {
  createClarification,
  listClarifications,
  answerClarification,
  createDispute,
  listDisputes,
  resolveDispute,
  createWaitlist,
  listWaitlists,
  admitWaitlist,
  createTemplate,
  listTemplates,
  cloneTemplate,
  createRejudge,
  listRejudgeJobs,
  processRejudge,
} from "../controllers/contest-extensions.controller";
import { authenticate, requireAuth, authorize } from "../middleware/auth";

const router = Router();

router.use(authenticate, requireAuth);

// --- Clarifications ---
router.post("/:contestId/clarifications", createClarification);
router.get("/:contestId/clarifications", listClarifications);
router.post("/clarifications/:clarificationId/answer", authorize("SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"), answerClarification);

// --- Disputes ---
router.post("/:contestId/disputes", createDispute);
router.get("/:contestId/disputes", listDisputes);
router.post("/disputes/:disputeId/resolve", authorize("SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"), resolveDispute);

// --- Waitlists ---
router.post("/:contestId/waitlist", createWaitlist);
router.get("/:contestId/waitlist", listWaitlists);
router.post("/waitlist/:waitlistId/admit", authorize("SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"), admitWaitlist);

// --- Templates ---
router.post("/templates", authorize("SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"), createTemplate);
router.get("/templates", listTemplates);
router.post("/templates/:templateId/clone", authorize("SUPER_ADMIN", "CLUB_MEMBER", "CONTEST_LEAD"), cloneTemplate);

// --- Rejudge ---
router.post("/submissions/:submissionId/rejudge", createRejudge);
router.get("/rejudge-jobs", listRejudgeJobs);
router.post("/rejudge-jobs/:jobId/process", authorize("SUPER_ADMIN", "CLUB_MEMBER"), processRejudge);

export default router;
