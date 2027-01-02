import { Router } from "express";
import { listLabPrograms } from "../services/labProgramLibrary.service";
import { authenticate, requireAuth, authorize, ensureNotSuspended, ensureOnboardingComplete } from "../middleware/auth";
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
  createHodFacultyHandler,
  bulkImportHodFacultyHandler,
  reconcileOfficialFacultyHandler,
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
  createRecurringLabScheduleHandler,
  listRecurringLabSchedulesHandler,
  manageRecurringLabScheduleHandler,
  editLabSessionHandler,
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
  hodExperimentMatrixHandler,
  hodAcademicSupportAlertsHandler,
  hodAcademicSupportAlertActionHandler,
  hodAcademicIntelligenceExportHandler,
  hodLanguageAnalyticsHandler,
  hodLanguageAnalyticsExportHandler,
  hodFacultyWorkloadHandler,
  internalMarksWorkspaceHandler,
  internalMarksCriteriaHandler,
  internalMarksBulkSaveHandler,
  studentInternalMarksHandler,
  exportInternalMarksHandler,
  hodDataIntegrityReportHandler,
  hodDataIntegrityRepairHandler,
  studentActivityDayDetailsHandler,
  authorizedActivityHeatmapHandler,
  authorizedActivityDayDetailsHandler,
  labCancellationReasonsHandler,
  cancelLabSessionHandler,
  rescheduleLabSessionHandler,
  verifyLabDeliveryHandler,
  hodLabMonitoringHandler,
  listAcademicHolidaysHandler,
  createAcademicHolidayHandler,
  deleteAcademicHolidayHandler,
  startLabSessionHandler,
  pauseLabSessionHandler,
  resumeLabSessionHandler,
  endLabSessionHandler,
} from "../controllers/portal.controller";

const router = Router();

router.use(authenticate, requireAuth, ensureNotSuspended);

// Student portal (enforce one-time onboarding server-side; profile/validation/logout remain allowed!)
router.get("/student/dashboard", authorize("STUDENT"), ensureOnboardingComplete, studentDashboardHandler);
router.get("/student/activity-heatmap", authorize("STUDENT"), ensureOnboardingComplete, studentActivityHeatmapHandler);
router.get("/student/activity-heatmap/day", authorize("STUDENT"), ensureOnboardingComplete, studentActivityDayDetailsHandler);
router.get("/student/ml-rote-question", authorize("STUDENT"), ensureOnboardingComplete, getMlRoteQuestionHandler);
router.get("/student/lab-programs", authorize("STUDENT"), ensureOnboardingComplete, async (req: any, res, next) => {
  try {
    const { prisma } = require("../lib/prisma");
    const subjectCode = req.query.subjectCode ? String(req.query.subjectCode).trim().toUpperCase() : undefined;
    // Strictly check confirmed active LabAllocation before returning lab programs!
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { registrationNumber: true },
    });
    if (!user?.registrationNumber) {
      res.json({ success: true, data: [] });
      return;
    }
    const master = await prisma.studentMaster.findUnique({
      where: { registrationNumber: user.registrationNumber },
      include: { allocations: { where: { isActive: true }, select: { subjectCode: true } } },
    });
    const allowedCodes = new Set((master?.allocations || []).map((a: any) => a.subjectCode.toUpperCase()));
    if (allowedCodes.size === 0 || (subjectCode && !allowedCodes.has(subjectCode))) {
      res.json({ success: true, data: [] });
      return;
    }
    const data = await listLabPrograms({ subjectCode, includeDrafts: false, studentView: true });
    const filtered = Array.isArray(data)
      ? data.filter((p: any) => allowedCodes.has(String(p.subjectCode || "").toUpperCase()))
      : [];
    res.json({ success: true, data: filtered });
  } catch (err) {
    next(err);
  }
});
router.get("/student/lab-sequence", authorize("STUDENT"), ensureOnboardingComplete, async (req: any, res, next) => {
  try {
    const { getStudentLabSequence } = require("../services/labSequence.service");
    const data = await getStudentLabSequence(req.user!.id, {
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      problemId: req.query.problemId ? String(req.query.problemId) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.get("/student/academics", authorize("STUDENT"), ensureOnboardingComplete, studentAcademicsHandler);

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
router.post("/hod/faculty", authorize("ADMIN", "SUPER_ADMIN"), createHodFacultyHandler);
router.post("/hod/faculty/bulk-import", authorize("ADMIN", "SUPER_ADMIN"), bulkImportHodFacultyHandler);
router.post("/hod/faculty/reconcile-official", authorize("ADMIN", "SUPER_ADMIN"), reconcileOfficialFacultyHandler);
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
router.post("/lab-records/:recordId/approve", authorize("FACULTY"), approveLabRecordHandler);
router.post("/lab-records/:recordId/request-corrections", authorize("FACULTY"), requestCorrectionsLabRecordHandler);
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
router.post("/violations/:violationId/review", authorize("FACULTY"), reviewViolationHandler);
router.get("/hod/anti-cheating/policy", authorize("ADMIN", "SUPER_ADMIN"), getHodAntiCheatingPolicyHandler);
router.put("/hod/anti-cheating/policy", authorize("ADMIN", "SUPER_ADMIN"), updateHodAntiCheatingPolicyHandler);

// Automatic Laboratory Scheduling, Feedback & Attendance
router.get("/hod/lab-schedules/options", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), hodLabScheduleOptionsHandler);
router.get("/hod/lab-schedules", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), listHodLabSchedulesHandler);
router.post("/hod/lab-schedules", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), createHodLabScheduleHandler);
router.get("/hod/lab-schedules/recurring", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), listRecurringLabSchedulesHandler);
router.post("/hod/lab-schedules/recurring", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), createRecurringLabScheduleHandler);
router.patch("/hod/lab-schedules/recurring/:recurrenceId", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), manageRecurringLabScheduleHandler);
router.patch("/hod/lab-schedules/:scheduleId", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), editLabSessionHandler);
router.patch("/hod/lab-schedules/:scheduleId/status", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), updateHodLabScheduleStatusHandler);
router.post("/hod/lab-schedules/:scheduleId/start", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), startLabSessionHandler);
router.post("/hod/lab-schedules/:scheduleId/pause", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), pauseLabSessionHandler);
router.post("/hod/lab-schedules/:scheduleId/resume", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), resumeLabSessionHandler);
router.post("/hod/lab-schedules/:scheduleId/end", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), endLabSessionHandler);
router.get("/student/lab-access", authorize("STUDENT"), ensureOnboardingComplete, async (req: any, res, next) => {
  try {
    const { getStudentLabAccessMap } = require("../services/labSessionAccess.service");
    res.json({ success: true, data: await getStudentLabAccessMap(req.user!.id) });
  } catch (err) {
    next(err);
  }
});
router.get("/hod/lab-schedules/cancellation-reasons", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), labCancellationReasonsHandler);
router.get("/hod/lab-schedules/monitoring", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), hodLabMonitoringHandler);
router.post("/hod/lab-schedules/:scheduleId/cancel", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), cancelLabSessionHandler);
router.post("/hod/lab-schedules/:scheduleId/reschedule", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), rescheduleLabSessionHandler);
router.post("/hod/lab-schedules/:scheduleId/verify-delivery", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), verifyLabDeliveryHandler);
router.get("/hod/lab-holidays", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), listAcademicHolidaysHandler);
router.post("/hod/lab-holidays", authorize("ADMIN", "SUPER_ADMIN"), createAcademicHolidayHandler);
router.delete("/hod/lab-holidays/:holidayId", authorize("ADMIN", "SUPER_ADMIN"), deleteAcademicHolidayHandler);

// Faculty-Specific Week-Wise Laboratory Question Management
router.get("/lab-questions/context", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { getLabQuestionsContext } = require("../services/labSessionQuestions.service");
    res.json({ success: true, data: await getLabQuestionsContext({ id: req.user!.id, role: req.user!.role }) });
  } catch (err) {
    next(err);
  }
});
router.get("/lab-questions/sessions/:scheduleId", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { listSessionQuestions } = require("../services/labSessionQuestions.service");
    res.json({ success: true, data: await listSessionQuestions(req.params.scheduleId, { id: req.user!.id, role: req.user!.role }) });
  } catch (err) {
    next(err);
  }
});
router.post("/lab-questions/sessions/:scheduleId", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { assignQuestionToSession } = require("../services/labSessionQuestions.service");
    const data = await assignQuestionToSession(req.params.scheduleId, { id: req.user!.id, role: req.user!.role }, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.post("/lab-questions/sessions/:scheduleId/reorder", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { reorderSessionQuestions } = require("../services/labSessionQuestions.service");
    const data = await reorderSessionQuestions(req.params.scheduleId, { id: req.user!.id, role: req.user!.role }, req.body?.orderedIds || []);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.post("/lab-questions/sessions/:sourceScheduleId/copy", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { copySessionQuestions } = require("../services/labSessionQuestions.service");
    const data = await copySessionQuestions(req.params.sourceScheduleId, String(req.body?.targetScheduleId || ""), { id: req.user!.id, role: req.user!.role });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.patch("/lab-questions/:labQuestionId", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { updateSessionQuestion } = require("../services/labSessionQuestions.service");
    const data = await updateSessionQuestion(req.params.labQuestionId, { id: req.user!.id, role: req.user!.role }, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.delete("/lab-questions/:labQuestionId", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { deleteSessionQuestion } = require("../services/labSessionQuestions.service");
    const data = await deleteSessionQuestion(req.params.labQuestionId, { id: req.user!.id, role: req.user!.role });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
});
router.get("/student/session-questions", authorize("STUDENT"), ensureOnboardingComplete, async (req: any, res, next) => {
  try {
    const { getStudentAllocatedSessionQuestions } = require("../services/labSessionQuestions.service");
    const subjectCode = req.query.subjectCode ? String(req.query.subjectCode) : undefined;
    res.json({ success: true, data: await getStudentAllocatedSessionQuestions(req.user!.id, subjectCode) });
  } catch (err) {
    next(err);
  }
});
router.get("/hod/lab-questions/monitoring", authorize("ADMIN", "SUPER_ADMIN"), async (_req: any, res, next) => {
  try {
    const { getHodLabQuestionsMonitoring } = require("../services/labSessionQuestions.service");
    res.json({ success: true, data: await getHodLabQuestionsMonitoring() });
  } catch (err) {
    next(err);
  }
});

router.get("/student/pending-feedback", authorize("STUDENT"), getStudentPendingFeedbackHandler);
router.post("/student/labs/:scheduleId/checkin", authorize("STUDENT"), studentLabCheckInHandler);
router.post("/student/feedback", authorize("STUDENT"), submitStudentFeedbackHandler);
router.post("/practice/:problemId/bookmark", authorize("STUDENT"), togglePracticeBookmarkHandler);

router.post("/attendance/:attendanceId/correct", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), correctAttendanceHandler);
router.get("/faculty/feedback-dashboard", authorize("FACULTY"), facultyFeedbackDashboardHandler);
router.get("/hod/feedback-dashboard", authorize("ADMIN", "SUPER_ADMIN"), hodFeedbackDashboardHandler);
router.get("/feedback/export", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), exportFeedbackReportHandler);

// Student General Feedback & Bug Reporting (PostgreSQL-backed)
router.get("/student/platform-feedback", authorize("STUDENT"), async (req: any, res, next) => {
  try {
    const { prisma } = require("../lib/prisma");
    const rows = await prisma.platformFeedback.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

router.post("/student/platform-feedback", authorize("STUDENT"), async (req: any, res, next) => {
  try {
    const { prisma } = require("../lib/prisma");
    const { ApiError } = require("../middleware/error");
    const category = String(req.body?.category || "").trim().toUpperCase();
    const subject = String(req.body?.subject || "").trim().slice(0, 140);
    const comments = String(req.body?.comments || "").trim().slice(0, 2000);
    const rating = req.body?.rating !== undefined && req.body?.rating !== null ? Number(req.body.rating) : null;
    if (!category || !subject || !comments) {
      throw new ApiError("Category, subject, and comments are required", 400);
    }
    if (rating !== null && (rating < 1 || rating > 5)) {
      throw new ApiError("Rating must be between 1 and 5", 400);
    }
    const tenMinAgo = new Date(Date.now() - 10 * 60 * 1000);
    const dup = await prisma.platformFeedback.findFirst({
      where: { userId: req.user!.id, category, subject, createdAt: { gte: tenMinAgo } },
      select: { id: true },
    });
    if (dup) {
      throw new ApiError("Duplicate feedback submitted recently. Please wait before resubmitting.", 409);
    }
    const u = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { registrationNumber: true },
    });
    const created = await prisma.platformFeedback.create({
      data: {
        userId: req.user!.id,
        registrationNumber: u?.registrationNumber || null,
        category,
        rating,
        subject,
        comments,
        status: "OPEN",
      },
    });
    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
});

router.get("/hod/platform-feedback", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { prisma } = require("../lib/prisma");
    const where: any = {};
    if (req.query.category && req.query.category !== "ALL") where.category = String(req.query.category);
    if (req.query.status && req.query.status !== "ALL") where.status = String(req.query.status);
    const rows = await prisma.platformFeedback.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
    });
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
});

router.patch("/hod/platform-feedback/:id", authorize("ADMIN", "SUPER_ADMIN"), async (req: any, res, next) => {
  try {
    const { prisma } = require("../lib/prisma");
    const { ApiError } = require("../middleware/error");
    const status = String(req.body?.status || "").toUpperCase();
    if (!["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"].includes(status)) {
      throw new ApiError("Invalid status", 400);
    }
    const hodResponse = req.body?.hodResponse !== undefined ? String(req.body.hodResponse).slice(0, 1000) : undefined;
    const updated = await prisma.platformFeedback.update({
      where: { id: req.params.id },
      data: {
        status,
        ...(hodResponse !== undefined ? { hodResponse } : {}),
        reviewedBy: req.user!.id,
        reviewedAt: new Date(),
      },
    });
    await prisma.auditLog.create({
      data: {
        actorId: req.user!.id,
        action: "PLATFORM_FEEDBACK_UPDATED",
        resource: "PlatformFeedback",
        resourceId: updated.id,
        details: { status, hodResponse: hodResponse || null },
      },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
});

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
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { prisma } = require("../lib/prisma");
    let viewerReg: string | null = req.user?.registrationNumber || null;
    if (!viewerReg && req.user?.id) {
      const u = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { registrationNumber: true },
      });
      viewerReg = u?.registrationNumber || null;
    }
    const data = await getUnifiedLeaderboard({
      page: Number(req.query.page) || 1,
      limit: Number(req.query.limit) || 25,
      search: req.query.search ? String(req.query.search) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      sortBy: req.query.sortBy ? String(req.query.sortBy) : undefined,
      viewerRegistrationNumber: viewerReg,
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
router.get("/hod/language-analytics", authorize("ADMIN", "SUPER_ADMIN"), hodLanguageAnalyticsHandler);
router.get("/hod/language-analytics/export", authorize("ADMIN", "SUPER_ADMIN"), hodLanguageAnalyticsExportHandler);
router.get("/hod/faculty-workload", authorize("ADMIN", "SUPER_ADMIN"), hodFacultyWorkloadHandler);
router.get("/internal-marks", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), internalMarksWorkspaceHandler);
router.post("/internal-marks/criteria", authorize("FACULTY"), internalMarksCriteriaHandler);
router.post("/internal-marks/save", authorize("FACULTY"), internalMarksBulkSaveHandler);
router.get("/internal-marks/export", authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), exportInternalMarksHandler);
router.get("/student/internal-marks", authorize("STUDENT"), studentInternalMarksHandler);
router.get(
  "/students/:registrationNumber/360",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  student360ProfileHandler
);
router.get(
  "/students/:identifier/details",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const { getStudentPublicDetails } = require("../services/studentDetails.service");
      const data = await getStudentPublicDetails(
        req.params.identifier,
        req.user?.role || "STUDENT",
        typeof req.query.battleId === "string" ? req.query.battleId : undefined,
        req.user?.id
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);
router.get(
  "/students/:identifier/activity-heatmap",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  authorizedActivityHeatmapHandler
);
router.get(
  "/students/:identifier/activity-heatmap/day",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  authorizedActivityDayDetailsHandler
);
router.post(
  "/students/:identifier/leetcode-refresh",
  authorize("STUDENT", "FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const { refreshStudentLeetCodeDetails } = require("../services/studentDetails.service");
      const data = await refreshStudentLeetCodeDetails(
        req.params.identifier,
        req.user?.role || "STUDENT",
        req.user!.id
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);
router.get("/hod/academic-intelligence", authorize("ADMIN", "SUPER_ADMIN"), hodAcademicIntelligenceHandler);
router.get("/hod/academic-intelligence/matrix", authorize("ADMIN", "SUPER_ADMIN", "FACULTY"), hodExperimentMatrixHandler);
router.get("/hod/academic-intelligence/alerts", authorize("ADMIN", "SUPER_ADMIN"), hodAcademicSupportAlertsHandler);
router.post("/hod/academic-intelligence/alerts/action", authorize("ADMIN", "SUPER_ADMIN"), hodAcademicSupportAlertActionHandler);
router.get("/hod/academic-intelligence/export", authorize("ADMIN", "SUPER_ADMIN"), hodAcademicIntelligenceExportHandler);
router.get("/hod/data-integrity", authorize("ADMIN", "SUPER_ADMIN"), hodDataIntegrityReportHandler);
router.post("/hod/data-integrity/repair", authorize("ADMIN", "SUPER_ADMIN"), hodDataIntegrityRepairHandler);

import multer from "multer";
import { getStudentMasterHealth } from "../lib/studentMasterDb";
import {
  previewFacultyAllocationMapping,
  confirmFacultyAllocationMapping,
  getConsolidatedMappingOverview,
  rollbackAllocationBatch,
  getFacultyAuthorizedOptions,
  updateFacultyAllocationMapping,
  removeFacultyAllocationMapping,
  exportFacultyAllocatedStudents,
  getAllocationResetPreview,
  resetAllLabAllocations,
} from "../services/facultyMapping.service";

const mappingUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

router.get(
  "/allocations/my-options",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const data = await getFacultyAuthorizedOptions(
        req.user!.id,
        req.user!.role,
        req.query?.facultyId ? String(req.query.facultyId) : undefined
      );
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/allocations/export",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const { csv } = await exportFacultyAllocatedStudents({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        facultyId: req.query?.facultyId ? String(req.query.facultyId) : undefined,
        subjectCode: req.query?.subjectCode ? String(req.query.subjectCode) : undefined,
        section: req.query?.section ? String(req.query.section) : undefined,
      });
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="allocated-students.csv"');
      res.send(csv);
    } catch (err) {
      next(err);
    }
  }
);

router.patch(
  "/allocations/:allocationId",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const data = await updateFacultyAllocationMapping({
        allocationId: req.params.allocationId,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        section: req.body?.section,
        group: req.body?.group,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.delete(
  "/allocations/:allocationId",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const data = await removeFacultyAllocationMapping({
        allocationId: req.params.allocationId,
        actorId: req.user!.id,
        actorRole: req.user!.role,
        reason: req.body?.reason,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/hod/system-health",
  authorize("ADMIN", "SUPER_ADMIN"),
  async (_req, res, next) => {
    try {
      const { readFileSync, existsSync } = require("fs");
      const { join } = require("path");
      const { prisma } = require("../lib/prisma");
      const { getMetricsSnapshot } = require("../lib/metrics");
      const { getCacheHealth } = require("../lib/cache");
      const { getAllBreakerStates } = require("../lib/circuitBreaker");
      const { getSubmissionQueue } = require("../queues/connection");

      // Build/deployed commit
      let deployedCommit = "unknown";
      try {
        const bp = join(__dirname, "..", "..", "dist", "build-info.json");
        if (existsSync(bp)) {
          const parsed = JSON.parse(readFileSync(bp, "utf8"));
          if (parsed?.commit) deployedCommit = parsed.commit;
        }
      } catch {}
      if (deployedCommit === "unknown") {
        deployedCommit =
          process.env.RAILWAY_GIT_COMMIT ||
          process.env.RAILWAY_GIT_COMMIT_SHA ||
          process.env.GIT_COMMIT ||
          "unknown";
      }

      // Live DB latency ping
      let dbStatus: "connected" | "disconnected" = "disconnected";
      let dbLatencyMs: number | null = null;
      try {
        const t0 = performance.now();
        await prisma.$queryRaw`SELECT 1`;
        dbLatencyMs = Math.round((performance.now() - t0) * 100) / 100;
        dbStatus = "connected";
      } catch {}

      // Active sessions & last backup
      const [activeSessions, lastBackup] = await Promise.all([
        dbStatus === "connected"
          ? prisma.refreshToken
              .count({ where: { revokedAt: null, expiresAt: { gt: new Date() } } })
              .catch(() => null)
          : Promise.resolve(null),
        dbStatus === "connected"
          ? prisma.auditLog
              .findFirst({
                where: {
                  action: {
                    in: ["ACADEMIC_BACKUP_CREATED", "LAB_ALLOCATIONS_BACKUP_CREATED"],
                  },
                },
                orderBy: { createdAt: "desc" },
                select: { id: true, action: true, createdAt: true },
              })
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      // Queue stats (null when Redis unavailable — never fake zeroes)
      let queueStats: {
        status: string;
        waiting: number | null;
        active: number | null;
        failed: number | null;
        delayed: number | null;
      } = { status: "unavailable", waiting: null, active: null, failed: null, delayed: null };
      try {
        const q = await getSubmissionQueue();
        if (q) {
          const counts = await q.getJobCounts("waiting", "active", "failed", "delayed");
          queueStats = {
            status: "connected",
            waiting: counts.waiting ?? 0,
            active: counts.active ?? 0,
            failed: counts.failed ?? 0,
            delayed: counts.delayed ?? 0,
          };
        }
      } catch {}

      res.json({
        success: true,
        data: {
          service: "rgmcse-compiler-api",
          status: dbStatus === "connected" ? "healthy" : "degraded",
          timestamp: new Date().toISOString(),
          deployedCommit,
          metrics: getMetricsSnapshot(),
          database: {
            status: dbStatus,
            latencyMs: dbLatencyMs,
            connectionLimitPerReplica: Math.max(5, Number(process.env.DB_CONNECTION_LIMIT || 10) || 10),
            statementTimeoutMs: Math.max(5000, Number(process.env.DB_STATEMENT_TIMEOUT_MS || 15000) || 15000),
          },
          cache: getCacheHealth(),
          queue: queueStats,
          compiler: {
            provider: process.env.COMPILER_PROVIDER || "docker",
            e2bConfigured: Boolean(process.env.E2B_API_KEY),
            workerConcurrency: parseInt(process.env.COMPILER_WORKER_CONCURRENCY || "2", 10),
            maxConcurrentSandboxes: parseInt(process.env.E2B_MAX_CONCURRENT_SANDBOXES || "10", 10),
            circuitBreakers: getAllBreakerStates(),
          },
          activeAuthenticatedSessions: activeSessions,
          lastSuccessfulBackup: lastBackup
            ? { id: lastBackup.id, action: lastBackup.action, createdAt: lastBackup.createdAt }
            : null,
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/hod/allocations/reset-preview",
  authorize("ADMIN", "SUPER_ADMIN"),
  async (_req, res, next) => {
    try {
      const data = await getAllocationResetPreview();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/hod/allocations/reset",
  authorize("ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const data = await resetAllLabAllocations({
        actorId: req.user!.id,
        password: String(req.body?.password || ""),
        confirmation: String(req.body?.confirmation || ""),
        ipAddress: req.ip || null,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/student-master/health",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (_req, res, next) => {
    try {
      const data = await getStudentMasterHealth();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.get(
  "/allocations/consolidated",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (_req, res, next) => {
    try {
      const data = await getConsolidatedMappingOverview();
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/allocations/preview/file",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  mappingUpload.single("file"),
  async (req: any, res, next) => {
    try {
      const data = await previewFacultyAllocationMapping({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        inputType: "file",
        file: req.file ? { originalname: req.file.originalname, buffer: req.file.buffer } : undefined,
        academicYear: String(req.body?.academicYear || "2026-2027"),
        year: Number(req.body?.year || 3),
        semester: Number(req.body?.semester || 2),
        department: String(req.body?.department || "CSE"),
        subjectCode: String(req.body?.subjectCode || "ML"),
        subjectName: req.body?.subjectName,
        section: req.body?.section,
        group: req.body?.group,
        facultyId: req.body?.facultyId,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/allocations/preview/paste",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const data = await previewFacultyAllocationMapping({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        inputType: "paste",
        pastedText: req.body?.pastedText,
        academicYear: String(req.body?.academicYear || "2026-2027"),
        year: Number(req.body?.year || 3),
        semester: Number(req.body?.semester || 2),
        department: String(req.body?.department || "CSE"),
        subjectCode: String(req.body?.subjectCode || "ML"),
        subjectName: req.body?.subjectName,
        section: req.body?.section,
        group: req.body?.group,
        facultyId: req.body?.facultyId,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/allocations/preview",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  mappingUpload.single("file"),
  async (req: any, res, next) => {
    try {
      const data = await previewFacultyAllocationMapping({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        inputType: req.file ? "file" : "paste",
        file: req.file ? { originalname: req.file.originalname, buffer: req.file.buffer } : undefined,
        pastedText: req.body?.pastedText,
        academicYear: String(req.body?.academicYear || "2026-2027"),
        year: Number(req.body?.year || 3),
        semester: Number(req.body?.semester || 2),
        department: String(req.body?.department || "CSE"),
        subjectCode: String(req.body?.subjectCode || "ML"),
        subjectName: req.body?.subjectName,
        section: req.body?.section,
        group: req.body?.group,
        facultyId: req.body?.facultyId,
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/allocations/confirm",
  authorize("FACULTY", "ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const data = await confirmFacultyAllocationMapping({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        registrationNumbers: Array.isArray(req.body?.registrationNumbers) ? req.body.registrationNumbers : [],
        newStudents: Array.isArray(req.body?.newStudents) ? req.body.newStudents : [],
        academicYear: String(req.body?.academicYear || "2026-2027"),
        year: Number(req.body?.year || 3),
        semester: Number(req.body?.semester || 2),
        subjectCode: String(req.body?.subjectCode || "ML"),
        subjectName: req.body?.subjectName,
        section: req.body?.section,
        group: req.body?.group,
        facultyId: req.body?.facultyId,
        allowReassign: Boolean(req.body?.allowReassign),
      });
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/allocations/rollback/:batchId",
  authorize("ADMIN", "SUPER_ADMIN"),
  async (req: any, res, next) => {
    try {
      const data = await rollbackAllocationBatch(req.params.batchId, req.user!.id);
      res.json({ success: true, data });
    } catch (err) {
      next(err);
    }
  }
);

export default router;
