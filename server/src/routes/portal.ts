import { Router } from "express";
import { listLabPrograms } from "../services/labProgramLibrary.service";
import { authenticate, requireAuth, authorize, ensureNotSuspended } from "../middleware/auth";
import {
  studentDashboardHandler,
  studentActivityHeatmapHandler,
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
  downloadLabRecordCertificateHandler,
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
  togglePracticeBookmarkHandler,
  reviewViolationHandler,
  getHodAntiCheatingPolicyHandler,
  updateHodAntiCheatingPolicyHandler,
  hodLabScheduleOptionsHandler,
  listHodLabSchedulesHandler,
  createHodLabScheduleHandler,
  updateHodLabScheduleStatusHandler,
  getStudentPendingFeedbackHandler,
  studentLabCheckInHandler,
  submitStudentFeedbackHandler,
  correctAttendanceHandler,
  facultyFeedbackDashboardHandler,
  hodFeedbackDashboardHandler,
  exportFeedbackReportHandler,
  getStudentCodingProfileHandler,
  linkStudentLeetCodeHandler,
  syncStudentLeetCodeHandler,
  unlinkStudentLeetCodeHandler,
  leetCodeLeaderboardHandler,
  contestLeaderboardTabHandler,
  communityContributionsTabHandler,
  getHodLeetCodeScoringHandler,
  updateHodLeetCodeScoringHandler,
  getMlRoteQuestionHandler,
  facultyAnalyticsOverviewHandler,
  facultyExperimentStudentsHandler,
  addAcademicSupportNoteHandler,
  student360ProfileHandler,
  facultyReminderHandler,
  hodAcademicIntelligenceHandler,
  hodDataIntegrityReportHandler,
  hodDataIntegrityRepairHandler,
} from "../controllers/portal.controller";

const router = Router();

router.use(authenticate, requireAuth, ensureNotSuspended);

// Student portal
router.get("/student/dashboard", authorize("STUDENT"), studentDashboardHandler);
router.get("/student/activity-heatmap", authorize("STUDENT"), studentActivityHeatmapHandler);
router.get("/student/ml-rote-question", authorize("STUDENT"), getMlRoteQuestionHandler);
router.get("/student/lab-programs", authorize("STUDENT"), async (req: any, res, next) => {
  try {
    const subjectCode = (req.query.subjectCode as string) || undefined;
    // Student view: hide hidden test cases and expected outputs.
    const data = await listLabPrograms({ subjectCode, includeDrafts: false, studentView: true });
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
router.get("/lab-records/:recordId/certificate", authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"), downloadLabRecordCertificateHandler);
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
router.post("/assessment/reactivate/:participantId", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), reactivateAssessmentSessionHandler);
router.post("/assessment/suspend/:participantId", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), suspendAssessmentSessionHandler);
router.post("/violations/:violationId/review", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), reviewViolationHandler);
router.get("/hod/anti-cheating/policy", authorize("ADMIN", "SUPER_ADMIN"), getHodAntiCheatingPolicyHandler);
router.put("/hod/anti-cheating/policy", authorize("ADMIN", "SUPER_ADMIN"), updateHodAntiCheatingPolicyHandler);

// Automatic Laboratory Scheduling, Feedback & Attendance
router.get("/hod/lab-schedules/options", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), hodLabScheduleOptionsHandler);
router.get("/hod/lab-schedules", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), listHodLabSchedulesHandler);
router.post("/hod/lab-schedules", authorize("ADMIN", "SUPER_ADMIN"), createHodLabScheduleHandler);
router.patch("/hod/lab-schedules/:scheduleId/status", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), updateHodLabScheduleStatusHandler);

router.get("/student/pending-feedback", authorize("STUDENT"), getStudentPendingFeedbackHandler);
router.post("/student/labs/:scheduleId/checkin", authorize("STUDENT"), studentLabCheckInHandler);
router.post("/student/feedback", authorize("STUDENT"), submitStudentFeedbackHandler);
router.post("/practice/:problemId/bookmark", authorize("STUDENT"), togglePracticeBookmarkHandler);

router.post("/attendance/:attendanceId/correct", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), correctAttendanceHandler);
router.get("/faculty/feedback-dashboard", authorize("FACULTY"), facultyFeedbackDashboardHandler);
router.get("/hod/feedback-dashboard", authorize("ADMIN", "SUPER_ADMIN"), hodFeedbackDashboardHandler);
router.get("/feedback/export", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), exportFeedbackReportHandler);

// Student LeetCode Coding Profile & 3-Tab Community Leaderboard
router.get("/student/coding-profile", authorize("STUDENT"), getStudentCodingProfileHandler);
router.post("/student/coding-profile/link", authorize("STUDENT"), linkStudentLeetCodeHandler);
router.post("/student/coding-profile/sync", authorize("STUDENT"), syncStudentLeetCodeHandler);
router.delete("/student/coding-profile", authorize("STUDENT"), unlinkStudentLeetCodeHandler);

router.get("/leaderboard/leetcode", leetCodeLeaderboardHandler);
router.get("/leaderboard/contests", contestLeaderboardTabHandler);
router.get("/leaderboard/community", communityContributionsTabHandler);
router.get("/leaderboard/unified", async (req: any, res, next) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getUnifiedLeaderboard } = require("../services/leetcodeSync.service");
    const data = await getUnifiedLeaderboard({
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 25,
      search: req.query.search ? String(req.query.search) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      sortBy: req.query.sortBy ? String(req.query.sortBy) : undefined,
      viewerRegistrationNumber: req.user?.registrationNumber || null,
      viewerRole: req.user?.role || null,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.get("/leaderboard/leetcode-events", async (_req, res, next) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getLeetCodeExternalEvents } = require("../services/leetcodeSync.service");
    const data = await getLeetCodeExternalEvents();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.get("/hod/overall-weights", authorize("ADMIN", "SUPER_ADMIN"), async (_req, res, next) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { getOverallWeightConfig } = require("../services/leetcodeSync.service");
    const data = await getOverallWeightConfig();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.put("/hod/overall-weights", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { updateOverallWeightConfig } = require("../services/leetcodeSync.service");
    const data = await updateOverallWeightConfig(req.user!.id, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.get("/hod/leetcode-scoring", authorize("ADMIN", "SUPER_ADMIN"), getHodLeetCodeScoringHandler);
router.put("/hod/leetcode-scoring", authorize("ADMIN", "SUPER_ADMIN"), updateHodLeetCodeScoringHandler);

// Academic Intelligence, Faculty Analytics, Student 360, Reminders & Data Integrity
router.get("/faculty/analytics", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), facultyAnalyticsOverviewHandler);
router.get(
  "/faculty/experiments/:experimentId/students",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  facultyExperimentStudentsHandler
);
router.post("/faculty/support-note", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), addAcademicSupportNoteHandler);
router.post("/faculty/reminders", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), facultyReminderHandler);
router.get(
  "/students/:registrationNumber/360",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  student360ProfileHandler
);
router.get("/hod/academic-intelligence", authorize("ADMIN", "SUPER_ADMIN"), hodAcademicIntelligenceHandler);
router.get("/hod/data-integrity", authorize("ADMIN", "SUPER_ADMIN"), hodDataIntegrityReportHandler);
router.post("/hod/data-integrity/repair", authorize("ADMIN", "SUPER_ADMIN"), hodDataIntegrityRepairHandler);

export default router;
