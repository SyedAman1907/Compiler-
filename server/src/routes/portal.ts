import { Router } from "express";
import { listLabPrograms } from "../services/labProgramLibrary.service";
import { authenticate, requireAuth, authorize, ensureNotSuspended } from "../middleware/auth";
import {
  studentDashboardHandler,
  studentAcademicsHandler,
  facultyDashboardHandler,
  facultyStudentsHandler,
  hodDashboardHandler,
  hodStudentsHandler,
  hodRevokeSessionsHandler,
  hodAllocationsHandler,
  hodFacultyAllocationsSummaryHandler,
  hodFacultyGroupStudentsHandler,
  hodStudentWiseAllocationsHandler,
  manageHodAllocationHandler,
  hodAllocationReconcileHandler,
  exportReportHandler,
  listHodFacultyCredentialsHandler,
  createFacultyCredentialHandler,
  resetFacultyPasswordHandler,
  toggleFacultyStatusHandler,
  revokeFacultySessionsHandler,
  studentLabRecordsHandler,
  downloadLabRecordPdfHandler,
  retryLabRecordPdfHandler,
  facultyLabRecordsHandler,
  approveLabRecordHandler,
  requestCorrectionsLabRecordHandler,
  hodLabRecordsHandler,
  bulkZipLabRecordsHandler,
  verifyLabRecordHandler,
  getAssessmentPolicyHandler,
  reportAssessmentViolationHandler,
  acquireAssessmentLeaseHandler,
  heartbeatAssessmentLeaseHandler,
  reactivateAssessmentSessionHandler,
  suspendAssessmentSessionHandler,
  reviewViolationHandler,
  getHodAntiCheatingPolicyHandler,
  updateHodAntiCheatingPolicyHandler,
  startNewPracticeSessionHandler,
} from "../controllers/portal.controller";

const router = Router();

router.use(authenticate, requireAuth, ensureNotSuspended);

// Student portal
router.get("/student/dashboard", authorize("STUDENT"), studentDashboardHandler);
router.get("/student/lab-programs", authorize("STUDENT"), async (req: any, res, next) => {
  try {
    const subjectCode = (req.query.subjectCode as string) || undefined;
    const data = await listLabPrograms({ subjectCode, includeDrafts: false });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.get("/student/academics", authorize("STUDENT"), studentAcademicsHandler);

// Faculty portal
router.get("/faculty/dashboard", authorize("FACULTY"), facultyDashboardHandler);
router.get("/faculty/students", authorize("FACULTY"), facultyStudentsHandler);

// HOD / Admin portal
router.get("/hod/dashboard", authorize("ADMIN", "SUPER_ADMIN"), hodDashboardHandler);
router.get("/hod/students", authorize("ADMIN", "SUPER_ADMIN"), hodStudentsHandler);
router.post("/hod/students/:registrationNumber/revoke-sessions", authorize("ADMIN", "SUPER_ADMIN"), hodRevokeSessionsHandler);
router.get("/hod/allocations", authorize("ADMIN", "SUPER_ADMIN"), hodAllocationsHandler);
router.get("/hod/allocations/faculty-summary", authorize("ADMIN", "SUPER_ADMIN"), hodFacultyAllocationsSummaryHandler);
router.get("/hod/allocations/faculty-students", authorize("ADMIN", "SUPER_ADMIN"), hodFacultyGroupStudentsHandler);
router.get("/hod/allocations/student-wise", authorize("ADMIN", "SUPER_ADMIN"), hodStudentWiseAllocationsHandler);
router.post("/hod/allocations/manage", authorize("ADMIN", "SUPER_ADMIN"), manageHodAllocationHandler);
router.get("/hod/allocations/reconcile", authorize("ADMIN", "SUPER_ADMIN"), hodAllocationReconcileHandler);
router.get("/hod/faculty-credentials", authorize("ADMIN", "SUPER_ADMIN"), listHodFacultyCredentialsHandler);
router.post("/hod/faculty-credentials/:facultyId/create", authorize("ADMIN", "SUPER_ADMIN"), createFacultyCredentialHandler);
router.post("/hod/faculty-credentials/:facultyId/reset-password", authorize("ADMIN", "SUPER_ADMIN"), resetFacultyPasswordHandler);
router.patch("/hod/faculty-credentials/:facultyId/status", authorize("ADMIN", "SUPER_ADMIN"), toggleFacultyStatusHandler);
router.post("/hod/faculty-credentials/:facultyId/revoke-sessions", authorize("ADMIN", "SUPER_ADMIN"), revokeFacultySessionsHandler);

// Reports export (Faculty scoped or HOD institution-wide)
router.get("/reports/export", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), exportReportHandler);

// Laboratory Records & PDF generation
router.get("/student/lab-records", authorize("STUDENT"), studentLabRecordsHandler);
router.get("/lab-records/:recordId/download", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), downloadLabRecordPdfHandler);
router.post("/lab-records/:recordId/retry", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), retryLabRecordPdfHandler);
router.get("/faculty/lab-records", authorize("FACULTY"), facultyLabRecordsHandler);
router.post("/lab-records/:recordId/approve", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), approveLabRecordHandler);
router.post("/lab-records/:recordId/request-corrections", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), requestCorrectionsLabRecordHandler);
router.get("/hod/lab-records", authorize("ADMIN", "SUPER_ADMIN"), hodLabRecordsHandler);
router.post("/lab-records/bulk-zip", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), bulkZipLabRecordsHandler);
router.get("/lab-records/:recordId/verify", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), verifyLabRecordHandler);

// Server-authorized Assessment Policy & Violation Tracking
router.get("/assessment/policy", getAssessmentPolicyHandler);
router.post("/assessment/lease", authorize("STUDENT"), acquireAssessmentLeaseHandler);
router.post("/assessment/heartbeat", authorize("STUDENT"), heartbeatAssessmentLeaseHandler);
router.post("/assessment/violation", authorize("STUDENT"), reportAssessmentViolationHandler);
router.post("/assessment/practice-reset", authorize("STUDENT"), startNewPracticeSessionHandler);
router.post("/assessment/reactivate/:participantId", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), reactivateAssessmentSessionHandler);
router.post("/assessment/suspend/:participantId", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), suspendAssessmentSessionHandler);
router.post("/violations/:violationId/review", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), reviewViolationHandler);
router.get("/hod/anti-cheating/policy", authorize("ADMIN", "SUPER_ADMIN"), getHodAntiCheatingPolicyHandler);
router.put("/hod/anti-cheating/policy", authorize("ADMIN", "SUPER_ADMIN"), updateHodAntiCheatingPolicyHandler);

export default router;
