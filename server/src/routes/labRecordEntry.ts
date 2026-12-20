import { Router } from "express";
import { authenticate, requireAuth, authorize } from "../middleware/auth";
import {
  createOrUpdateEntryHandler,
  submitEntryHandler,
  reviewEntryHandler,
  lockEntryHandler,
  getEntriesHandler,
  getEntriesForReviewHandler,
} from "../controllers/labRecordEntry.controller";

const router = Router();

// Student: manage draft entries for a laboratory record
router.post(
  "/:labRecordId/entries",
  authenticate,
  requireAuth,
  authorize("STUDENT"),
  createOrUpdateEntryHandler
);

// Student: submit entry for review
router.post(
  "/entries/:entryId/submit",
  authenticate,
  requireAuth,
  authorize("STUDENT"),
  submitEntryHandler
);

// Faculty: review entry (approve / correction required)
router.post(
  "/entries/:entryId/review",
  authenticate,
  requireAuth,
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  reviewEntryHandler
);

// Faculty: lock an approved entry
router.post(
  "/entries/:entryId/lock",
  authenticate,
  requireAuth,
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  lockEntryHandler
);

// Get entries for a laboratory record (student/faculty scoped)
router.get(
  "/:labRecordId/entries",
  authenticate,
  requireAuth,
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  getEntriesHandler
);

// Faculty: get entries for review (scoped to assigned allocations)
router.get(
  "/entries/review",
  authenticate,
  requireAuth,
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  getEntriesForReviewHandler
);

export default router;
