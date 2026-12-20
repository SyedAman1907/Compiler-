import { Request, Response, NextFunction } from "express";
import { AuthRequest } from "../middleware/auth";
import { ApiError } from "../middleware/error";
import {
  createOrUpdateEntry,
  submitEntryForReview,
  reviewEntry,
  lockEntry,
  getEntriesForRecord,
  getEntriesForFacultyReview,
  autoCreateLabRecordEntry,
} from "../services/labRecordEntry.service";

/**
 * Student: create or update a draft lab record entry.
 */
export async function createOrUpdateEntryHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { labRecordId } = req.params;
    const data = await createOrUpdateEntry(req.user!.id, labRecordId, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

/**
 * Student: submit entry for faculty review.
 */
export async function submitEntryHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { entryId } = req.params;
    const data = await submitEntryForReview(req.user!.id, entryId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

/**
 * Faculty: review entry (approve / correction required).
 */
export async function reviewEntryHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { entryId } = req.params;
    const data = await reviewEntry(req.user!.id, entryId, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

/**
 * Faculty: lock an approved entry.
 */
export async function lockEntryHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { entryId } = req.params;
    const data = await lockEntry(req.user!.id, entryId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

/**
 * Get entries for a laboratory record (student/faculty scoped).
 */
export async function getEntriesHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { labRecordId } = req.params;
    const data = await getEntriesForRecord(labRecordId, req.user!.id, req.user!.role);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

/**
 * Faculty: get entries for review (scoped to assigned allocations).
 */
export async function getEntriesForReviewHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getEntriesForFacultyReview(req.user!.id, {
      labRecordId: req.query.labRecordId ? String(req.query.labRecordId) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

/**
 * Internal: auto-create entry from accepted submission (called by submission service).
 * Not exposed as a public HTTP route.
 */
export { autoCreateLabRecordEntry };

export const labRecordEntryController = {
  createOrUpdateEntry: createOrUpdateEntryHandler,
  submitEntry: submitEntryHandler,
  reviewEntry: reviewEntryHandler,
  lockEntry: lockEntryHandler,
  getEntries: getEntriesHandler,
  getEntriesForReview: getEntriesForReviewHandler,
  autoCreateLabRecordEntry,
};
