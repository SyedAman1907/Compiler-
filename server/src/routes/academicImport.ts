/**
 * CYNEX CodeArena - Academic Import Routes
 *
 * Routes for CSV/PDF import of student and faculty records,
 * lab allocation configuration, section master imports.
 */

import { Router } from "express";
import multer from "multer";
import {
  uploadAndParseFile,
  previewStudentImport,
  confirmStudentImport,
  confirmFacultyImport,
  configureLabAllocations,
  confirmSectionImport,
  getImportHistory,
  getStudentAllocations,
} from "@/controllers/academicImport.controller";
import { authenticate, requireAuth, authorize } from "@/middleware/auth";
import { NextFunction, Request, Response } from "express";
import { ApiError } from "@/middleware/error";

const router = Router();

// Configure multer for file uploads
const upload = multer({
  dest: "uploads/",
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
});

// =============================================================================
// FILE UPLOAD & PARSE
// =============================================================================

router.post(
  "/import/upload",
  authenticate,
  requireAuth,
  upload.single("file"),
  uploadAndParseFile
);

// =============================================================================
// STUDENT IMPORT
// =============================================================================

router.post(
  "/import/students/preview",
  authenticate,
  requireAuth,
  previewStudentImport
);

router.post(
  "/import/students/confirm",
  authenticate,
  requireAuth,
  authorize("ADMIN", "SUPER_ADMIN"),
  confirmStudentImport
);

// =============================================================================
// FACULTY IMPORT
// =============================================================================

router.post(
  "/import/faculty/preview",
  authenticate,
  requireAuth,
  previewStudentImport
);

router.post(
  "/import/faculty/confirm",
  authenticate,
  requireAuth,
  authorize("ADMIN", "SUPER_ADMIN"),
  confirmFacultyImport
);

// =============================================================================
// LAB ALLOCATIONS
// =============================================================================

router.post(
  "/allocations",
  authenticate,
  requireAuth,
  authorize("ADMIN", "SUPER_ADMIN"),
  configureLabAllocations
);

// =============================================================================
// SECTION MASTER IMPORT
// =============================================================================

router.post(
  "/import/sections/confirm",
  authenticate,
  requireAuth,
  authorize("ADMIN", "SUPER_ADMIN"),
  confirmSectionImport
);

// =============================================================================
// IMPORT HISTORY
// =============================================================================

router.get(
  "/import/history",
  authenticate,
  requireAuth,
  getImportHistory
);

// =============================================================================
// STUDENT ALLOCATIONS (HOD table)
// =============================================================================

router.get(
  "/allocations/students",
  authenticate,
  requireAuth,
  authorize("ADMIN", "SUPER_ADMIN", "FACULTY"),
  getStudentAllocations
);

// =============================================================================
// ERROR HANDLING FOR MULTER
// =============================================================================

router.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof multer.MulterError) {
    if (err.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ success: false, error: "File too large. Max 10MB." });
    }
    return res.status(400).json({ success: false, error: err.message });
  }
  if (err.statusCode) {
    return res.status(err.statusCode).json({ success: false, error: err.message });
  }
  res.status(500).json({ success: false, error: err.message || "Internal server error" });
  return;
});

export default router;
