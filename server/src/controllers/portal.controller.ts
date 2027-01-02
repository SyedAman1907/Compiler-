import { Response, NextFunction } from "express";
import {
  getInternalMarksWorkspace,
  upsertAssessmentCriteria,
  saveInternalMarksBulk,
  getStudentPublishedInternalMarks,
  exportInternalMarksBuffer,
} from "../services/internalMarks.service";
import { AuthRequest } from "../middleware/auth";
import {
  getStudentDashboard,
  getStudentActivityHeatmap,
  getStudentAttendanceAndMarks,
  togglePracticeBookmark,
  getFacultyDashboard,
  getFacultyStudents,
  getHodDashboard,
  getHodStudents,
  getHodAllocations,
  getHodFacultyAllocationsSummary,
  getHodFacultyGroupStudents,
  getHodStudentWiseAllocations,
  manageHodAllocation,
  getHodAllocationReconciliation,
  revokeStudentSessionsByRegNo,
  generateAcademicReportBuffer,
  listHodFacultyCredentials,
  createHodFacultyWithAllocations,
  bulkImportHodFaculty,
  reconcileOfficialFacultyAndAllocations,
  provisionOrResetFacultyCredential,
  setFacultyAccountStatus,
  revokeFacultySessions,
} from "../services/portal.service";
import {
  getFacultyAnalyticsOverview,
  getFacultyExperimentStudents,
  addAcademicSupportNote,
  getStudent360Profile,
  previewAndSendFacultyReminder,
  getHodAcademicIntelligence,
  getHodExperimentMatrix,
  getHodAcademicSupportAlerts,
  updateAcademicSupportAlertAction,
  exportHodAcademicIntelligence,
  getHodLanguageAnalytics,
  exportLanguageAnalyticsCsv,
  getHodFacultyWorkload,
  getDataIntegrityReport,
  runSafeDataRepair,
} from "../services/academicIntelligence.service";
import {
  syncStudentLabCompletions,
  getAuthorizedLabRecordPdf,
  getAuthorizedStandaloneCertificatePdf,
  enqueueLabRecordPdfGeneration,
  listFacultyLabRecords,
  listHodLabRecords,
  buildBulkLabRecordsZip,
} from "../services/labRecord.service";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import {
  getActiveAssessmentPolicy,
  recordAssessmentViolation,
  reactivateLabSession,
  suspendLabSession,
  acquireAssessmentLease,
  heartbeatAssessmentLease,
  reviewViolationRecord,
  getHodAntiCheatingPolicy,
  updateHodAntiCheatingPolicy,
} from "../services/assessmentPolicy.service";
import {
  checkInStudentToLab,
  correctAttendanceRecord,
  createHodLabSchedule,
  createRecurringLabSchedule,
  editLabSession,
  listRecurringLabSchedules,
  manageRecurringLabSchedule,
  generateFeedbackExportBuffer,
  getFacultyFeedbackDashboard,
  getHodFeedbackDashboard,
  getHodLabScheduleOptions,
  getPendingStudentFeedback,
  listHodLabSchedules,
  submitStudentLabFeedback,
  updateLabScheduleStatus,
} from "../services/labFeedbackAttendance.service";
import {
  getCommunityContributionsTab,
  getContestLeaderboardTab,
  getLeetCodeLeaderboard,
  getLeetCodeScoringConfig,
  getStudentCodingProfile,
  linkStudentLeetCodeProfile,
  syncSingleCodingProfile,
  unlinkStudentLeetCodeProfile,
  updateLeetCodeScoringConfig,
} from "../services/leetcodeSync.service";
import { ensureMlRoteLearningQuestion, getMlRoteQuestionId } from "../services/mlRoteQuestion.service";
import {
  getActivityDayDetails,
  getActivityHeatmap,
  resolveAuthorizedActivityUserId,
  type ActivityScope,
  type ActivityView,
} from "../services/activityHeatmap.service";

function parseActivityHeatmapQuery(query: Record<string, any>) {
  const viewRaw = String(query.view || "year").toLowerCase();
  const view: ActivityView =
    viewRaw === "month" || viewRaw === "quarter" || viewRaw === "year" ? viewRaw : "year";
  const scopeRaw = String(query.scope || "ALL").toUpperCase();
  const scope: ActivityScope =
    scopeRaw === "LAB" ||
    scopeRaw === "PRACTICE" ||
    scopeRaw === "BATTLE" ||
    scopeRaw === "CONTEST"
      ? scopeRaw
      : "ALL";
  const year = query.year ? Number(query.year) : undefined;
  const month = query.month ? Number(query.month) : undefined;
  const subjectCode = query.subjectCode ? String(query.subjectCode) : undefined;
  return { view, scope, year, month, subjectCode };
}

export async function studentDashboardHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getStudentDashboard(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function studentActivityHeatmapHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getStudentActivityHeatmap(req.user!.id, parseActivityHeatmapQuery(req.query));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function studentActivityDayDetailsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const date = String(req.query.date || "");
    const { scope, subjectCode } = parseActivityHeatmapQuery(req.query);
    const data = await getActivityDayDetails(req.user!.id, date, { scope, subjectCode });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function authorizedActivityHeatmapHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const targetUserId = await resolveAuthorizedActivityUserId(
      String(req.params.identifier || ""),
      req.user!.id,
      req.user!.role
    );
    const data = await getActivityHeatmap(targetUserId, parseActivityHeatmapQuery(req.query));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function authorizedActivityDayDetailsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const targetUserId = await resolveAuthorizedActivityUserId(
      String(req.params.identifier || ""),
      req.user!.id,
      req.user!.role
    );
    const date = String(req.query.date || "");
    const { scope, subjectCode } = parseActivityHeatmapQuery(req.query);
    const data = await getActivityDayDetails(targetUserId, date, { scope, subjectCode });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

// =============================================================================
// LAB CANCELLATION, RESCHEDULING, HOLIDAYS & FAIR MONITORING
// =============================================================================
import {
  CANCELLATION_REASONS,
  cancelLabSession,
  createAcademicHoliday,
  deleteAcademicHoliday,
  getHodLabMonitoring,
  listAcademicHolidays,
  rescheduleLabSession,
  verifyLabDelivery,
} from "../services/labLifecycle.service";

export async function labCancellationReasonsHandler(_req: AuthRequest, res: Response) {
  res.json({ success: true, data: CANCELLATION_REASONS });
}

export async function cancelLabSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await cancelLabSession(
      req.params.scheduleId,
      req.user!.id,
      req.user!.role,
      req.body || {}
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function rescheduleLabSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await rescheduleLabSession(
      req.params.scheduleId,
      req.user!.id,
      req.user!.role,
      req.body || {}
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function verifyLabDeliveryHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const conducted = req.body?.conducted !== false;
    const data = await verifyLabDelivery(
      req.params.scheduleId,
      req.user!.id,
      req.user!.role,
      conducted,
      req.body?.remarks
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodLabMonitoringHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodLabMonitoring({
      academicYearId: req.query.academicYearId ? String(req.query.academicYearId) : undefined,
      semesterId: req.query.semesterId ? String(req.query.semesterId) : undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      subjectId: req.query.subjectId ? String(req.query.subjectId) : undefined,
      facultyId: req.query.facultyId ? String(req.query.facultyId) : undefined,
      sectionId: req.query.sectionId ? String(req.query.sectionId) : undefined,
      groupName: req.query.groupName ? String(req.query.groupName) : undefined,
      weekNumber: req.query.weekNumber ? Number(req.query.weekNumber) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listAcademicHolidaysHandler(_req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await listAcademicHolidays();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createAcademicHolidayHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await createAcademicHoliday(req.user!.id, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteAcademicHolidayHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await deleteAcademicHoliday(req.params.holidayId, req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function studentAcademicsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getStudentAttendanceAndMarks(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function facultyDashboardHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getFacultyDashboard(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function facultyStudentsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    const data = await getFacultyStudents(req.user!.id, {
      page,
      limit,
      search: req.query.search ? String(req.query.search) : undefined,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodDashboardHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const year = req.query.year ? Number(req.query.year) : undefined;
    const semester = req.query.semester ? Number(req.query.semester) : undefined;
    const academicYear = req.query.academicYear ? String(req.query.academicYear).trim() : undefined;
    const data = await getHodDashboard({ year, semester, academicYear });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodStudentsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const data = await getHodStudents({
      page,
      limit,
      search: req.query.search ? String(req.query.search) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      subject: req.query.subject ? String(req.query.subject) : undefined,
      faculty: req.query.faculty ? String(req.query.faculty) : undefined,
      language: req.query.language ? String(req.query.language) : undefined,
      dobConfigured: req.query.dobConfigured ? String(req.query.dobConfigured) : undefined,
      profileCompleted: req.query.profileCompleted ? String(req.query.profileCompleted) : undefined,
      isActive: req.query.isActive ? String(req.query.isActive) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodRevokeSessionsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await revokeStudentSessionsByRegNo(req.params.registrationNumber, req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodAllocationsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const data = await getHodAllocations({
      page,
      limit,
      search: req.query.search ? String(req.query.search) : undefined,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodFacultyAllocationsSummaryHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodFacultyAllocationsSummary({
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodFacultyGroupStudentsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const facultyId = String(req.query.facultyId || "");
    const subjectCode = String(req.query.subjectCode || "");
    const group = String(req.query.group || "");
    if (!facultyId || !subjectCode || !group) {
      throw new ApiError("facultyId, subjectCode, and group are required", 400);
    }
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const data = await getHodFacultyGroupStudents({
      facultyId,
      subjectCode,
      group,
      section: req.query.section ? String(req.query.section) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
      page,
      limit,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodStudentWiseAllocationsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 25));
    const data = await getHodStudentWiseAllocations({
      page,
      limit,
      search: req.query.search ? String(req.query.search) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function manageHodAllocationHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { registrationNumber, subjectCode, facultyId, section, group } = req.body || {};
    if (!registrationNumber || !subjectCode || !facultyId) {
      throw new ApiError("registrationNumber, subjectCode, and facultyId are required", 400);
    }
    const data = await manageHodAllocation({
      registrationNumber: String(registrationNumber),
      subjectCode: String(subjectCode).toUpperCase() as "ML" | "CNS",
      facultyId: String(facultyId),
      section: section ? String(section).toUpperCase() : undefined,
      group: group ? (String(group).toUpperCase() as "A" | "B") : undefined,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodAllocationReconcileHandler(_req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodAllocationReconciliation();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function exportReportHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const type = (req.query.type as "students" | "allocations" | "community" | "marks" | "attendance" | "violations") || "allocations";
    const format = (req.query.format as "xlsx" | "pdf" | "csv") || "xlsx";
    const isFaculty = req.user!.role === "FACULTY";
    const result = await generateAcademicReportBuffer({
      type: isFaculty && type === "students" ? "allocations" : type,
      format,
      facultyUserId: isFaculty ? req.user!.id : undefined,
    });
    res.setHeader("Content-Type", result.mimeType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.send(result.buffer);
  } catch (err) {
    next(err);
  }
}

export async function listHodFacultyCredentialsHandler(_req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await listHodFacultyCredentials();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createHodFacultyHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await createHodFacultyWithAllocations(req.user!.id, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function bulkImportHodFacultyHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
    const data = await bulkImportHodFaculty(req.user!.id, rows);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function reconcileOfficialFacultyHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await reconcileOfficialFacultyAndAllocations(req.user!.id, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createFacultyCredentialHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await provisionOrResetFacultyCredential({
      facultyId: req.params.facultyId,
      adminUserId: req.user!.id,
      adminPassword: String(req.body?.adminPassword || ""),
      mode: "create",
    });
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function resetFacultyPasswordHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await provisionOrResetFacultyCredential({
      facultyId: req.params.facultyId,
      adminUserId: req.user!.id,
      adminPassword: String(req.body?.adminPassword || ""),
      mode: "reset",
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function toggleFacultyStatusHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await setFacultyAccountStatus({
      facultyId: req.params.facultyId,
      adminUserId: req.user!.id,
      adminPassword: String(req.body?.adminPassword || ""),
      active: Boolean(req.body?.active),
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function revokeFacultySessionsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await revokeFacultySessions(req.params.facultyId, req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

// =============================================================================
// LABORATORY RECORDS & PDF
// =============================================================================

export async function studentLabRecordsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await syncStudentLabCompletions(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function togglePracticeBookmarkHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const userId = req.user!.id;
    const problemId = req.params.problemId;
    if (!problemId) throw new ApiError("Problem ID is required", 400);
    const data = await togglePracticeBookmark(userId, problemId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function downloadLabRecordPdfHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { buffer, downloadName } = await getAuthorizedLabRecordPdf(
      req.params.recordId,
      req.user!.id,
      req.user!.role
    );
    const inline = req.query.inline === "1";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Cache-Control", "no-store");
    const safeName = String(downloadName || "Lab_Record.pdf").replace(/[\r\n"\\/;]/g, "_");
    res.setHeader(
      "Content-Disposition",
      `${inline ? "inline" : "attachment"}; filename="${safeName}"`
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function downloadLabRecordCertificateHandler(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const { buffer, downloadName } = await getAuthorizedStandaloneCertificatePdf(
      req.params.recordId,
      req.user!.id,
      req.user!.role
    );
    const inline = req.query.inline === "1";
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Cache-Control", "no-store");
    const safeName = String(downloadName || "Lab_Certificate.pdf").replace(/[\r\n"\\/;]/g, "_");
    res.setHeader(
      "Content-Disposition",
      `${inline ? "inline" : "attachment"}; filename="${safeName}"`
    );
    res.send(buffer);
  } catch (err) {
    next(err);
  }
}

export async function retryLabRecordPdfHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const record = await prisma.laboratoryRecord.findUnique({ where: { id: req.params.recordId } });
    if (!record) throw new ApiError("Record not found", 404);
    if (String(req.user!.role).toUpperCase() === "STUDENT") {
      const [student, user] = await Promise.all([
        prisma.studentMaster.findUnique({
          where: { id: record.studentMasterId },
          select: { registrationNumber: true },
        }),
        prisma.user.findUnique({
          where: { id: req.user!.id },
          select: { registrationNumber: true },
        }),
      ]);
      if (!student || !user?.registrationNumber || student.registrationNumber !== user.registrationNumber) {
        throw new ApiError("You are only authorized to regenerate your own laboratory records", 403);
      }
    }
    if (record.totalPrograms === 0 || record.completedPrograms < record.totalPrograms || record.approvalStatus !== "APPROVED") {
      throw new ApiError(
        "All required experiments must be completed and approved by your assigned faculty before generating the final PDF",
        400
      );
    }
    await prisma.laboratoryRecord.update({
      where: { id: record.id },
      data: { pdfStatus: "GENERATING", lastError: null },
    });
    enqueueLabRecordPdfGeneration(record.id);
    res.json({ success: true, data: { queued: true, recordId: record.id, pdfStatus: "GENERATING" } });
  } catch (err) {
    next(err);
  }
}

export async function facultyLabRecordsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await listFacultyLabRecords(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function approveLabRecordHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const updated = await prisma.laboratoryRecord.update({
      where: { id: req.params.recordId },
      data: {
        approvalStatus: "APPROVED",
        approvedBy: req.user!.id,
        approvedAt: new Date(),
        correctionNotes: null,
      },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function requestCorrectionsLabRecordHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const updated = await prisma.laboratoryRecord.update({
      where: { id: req.params.recordId },
      data: {
        approvalStatus: "CORRECTIONS_REQUESTED",
        correctionNotes: String(req.body?.notes || "Corrections requested by faculty"),
      },
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function hodLabRecordsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await listHodLabRecords({
      page: Math.max(1, Number(req.query.page) || 1),
      limit: Math.min(100, Math.max(1, Number(req.query.limit) || 25)),
      search: req.query.search ? String(req.query.search) : undefined,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      pdfStatus: req.query.pdfStatus ? String(req.query.pdfStatus) : undefined,
      approvalStatus: req.query.approvalStatus ? String(req.query.approvalStatus) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function bulkZipLabRecordsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const ids = Array.isArray(req.body?.recordIds) ? req.body.recordIds : [];
    const zipBuffer = await buildBulkLabRecordsZip(ids, req.user!.id, req.user!.role);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="cynex-lab-records.zip"`);
    res.send(zipBuffer);
  } catch (err) {
    next(err);
  }
}

export async function verifyLabRecordHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const rec = await prisma.laboratoryRecord.findUnique({ where: { id: req.params.recordId } });
    if (!rec) throw new ApiError("Laboratory record not found", 404);
    const student = await prisma.studentMaster.findUnique({
      where: { id: rec.studentMasterId },
      select: { registrationNumber: true, fullName: true, department: true, group: true },
    });
    res.json({ success: true, data: { record: rec, student, verified: true } });
  } catch (err) {
    next(err);
  }
}

export async function getAssessmentPolicyHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const policy = await getActiveAssessmentPolicy(req.user!.id);
    res.json({ success: true, data: policy });
  } catch (err) {
    next(err);
  }
}

export async function reportAssessmentViolationHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const result = await recordAssessmentViolation(req.user!.id, {
      eventId: req.body?.eventId,
      type: req.body?.type,
      description: req.body?.description,
      code: req.body?.code,
      language: req.body?.language,
      problemId: req.body?.problemId,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function acquireAssessmentLeaseHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await acquireAssessmentLease(
      req.user!.id,
      req.body?.tabId,
      Boolean(req.body?.takeover),
      req.body?.leaseToken
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function heartbeatAssessmentLeaseHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await heartbeatAssessmentLease(
      req.user!.id,
      req.body?.leaseToken,
      req.body?.activity,
      req.body?.tabId
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function reactivateAssessmentSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const updated = await reactivateLabSession(req.params.participantId, req.user!.id, req.body?.reason);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function suspendAssessmentSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const reason = String(req.body?.reason || "").trim();
    if (!reason) throw new ApiError("A suspension reason is required", 400);
    const updated = await suspendLabSession(req.params.participantId, req.user!.id, reason);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function reviewViolationHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const rawAction = String(req.body?.action || "").trim().toUpperCase();
    const action =
      rawAction === "DISMISS" || rawAction === "DENY"
        ? "DISMISS"
        : rawAction === "CONFIRM" || rawAction === "APPROVE"
        ? "CONFIRM"
        : null;
    if (!action) {
      throw new ApiError("Invalid review action. Expected CONFIRM/APPROVE or DISMISS/DENY.", 400);
    }
    const updated = await reviewViolationRecord(req.params.violationId, req.user!.id, {
      action,
      notes: req.body?.notes,
    });
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

export async function getHodAntiCheatingPolicyHandler(_req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodAntiCheatingPolicy();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateHodAntiCheatingPolicyHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await updateHodAntiCheatingPolicy(req.user!.id, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodLabScheduleOptionsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodLabScheduleOptions(req.user ? { id: req.user.id, role: req.user.role } : undefined);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createRecurringLabScheduleHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await createRecurringLabSchedule(req.user!.id, req.user!.role, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listRecurringLabSchedulesHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await listRecurringLabSchedules(req.user ? { id: req.user.id, role: req.user.role } : undefined);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function manageRecurringLabScheduleHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await manageRecurringLabSchedule(
      req.params.recurrenceId,
      req.user!.id,
      req.body?.action,
      req.body
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function editLabSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await editLabSession(req.params.scheduleId, req.user!.id, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function listHodLabSchedulesHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await listHodLabSchedules(
      {
        status: req.query.status as string | undefined,
        sectionId: req.query.sectionId as string | undefined,
      },
      req.user ? { id: req.user.id, role: req.user.role } : undefined
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function createHodLabScheduleHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await createHodLabSchedule(req.user!.id, req.body || {}, req.user!.role);
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateHodLabScheduleStatusHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await updateLabScheduleStatus(
      req.params.scheduleId,
      req.user!.id,
      req.body?.status,
      req.user!.role
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function startLabSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await updateLabScheduleStatus(
      req.params.scheduleId,
      req.user!.id,
      "ACTIVE" as any,
      req.user!.role
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function pauseLabSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await updateLabScheduleStatus(
      req.params.scheduleId,
      req.user!.id,
      "PAUSED" as any,
      req.user!.role
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function resumeLabSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await updateLabScheduleStatus(
      req.params.scheduleId,
      req.user!.id,
      "ACTIVE" as any,
      req.user!.role
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function endLabSessionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await updateLabScheduleStatus(
      req.params.scheduleId,
      req.user!.id,
      "ENDED" as any,
      req.user!.role
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getStudentPendingFeedbackHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getPendingStudentFeedback(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function studentLabCheckInHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await checkInStudentToLab(req.user!.id, req.params.scheduleId);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function submitStudentFeedbackHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await submitStudentLabFeedback(req.user!.id, req.body || {});
    res.status(201).json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function correctAttendanceHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await correctAttendanceRecord(
      req.user!.id,
      req.params.attendanceId,
      req.body?.status,
      req.body?.reason
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function facultyFeedbackDashboardHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getFacultyFeedbackDashboard(req.user!.id, {
      labScheduleId: req.query.labScheduleId as string | undefined,
      sectionId: req.query.sectionId as string | undefined,
      groupName: req.query.groupName as string | undefined,
      date: req.query.date as string | undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodFeedbackDashboardHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodFeedbackDashboard({
      facultyId: req.query.facultyId as string | undefined,
      sectionId: req.query.sectionId as string | undefined,
      subjectId: req.query.subjectId as string | undefined,
      groupName: req.query.groupName as string | undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function exportFeedbackReportHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const rawFormat = String(req.query.format || "pdf").toLowerCase();
    const format = rawFormat === "csv" ? "csv" : rawFormat === "xlsx" ? "xlsx" : "pdf";
    const file = await generateFeedbackExportBuffer({
      role: req.user!.role as "FACULTY" | "ADMIN" | "SUPER_ADMIN",
      userId: req.user!.id,
      format,
    });
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) {
    next(err);
  }
}

export async function getStudentCodingProfileHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getStudentCodingProfile(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function linkStudentLeetCodeHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await linkStudentLeetCodeProfile(req.user!.id, req.body?.usernameOrUrl || req.body?.username || "");
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function syncStudentLeetCodeHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const profile = await getStudentCodingProfile(req.user!.id);
    if (!profile) throw new ApiError("No LeetCode profile linked yet", 404);
    if (
      profile.lastSyncStatus === "SUCCESS" &&
      profile.lastSyncedAt &&
      Date.now() - new Date(profile.lastSyncedAt).getTime() < 15_000
    ) {
      throw new ApiError("Please wait a few seconds before syncing again", 429);
    }
    const data = await syncSingleCodingProfile(profile.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function unlinkStudentLeetCodeHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await unlinkStudentLeetCodeProfile(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function leetCodeLeaderboardHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { registrationNumber: true },
    });
    const data = await getLeetCodeLeaderboard(
      Number(req.query.page || 1),
      Number(req.query.limit || 25),
      user?.registrationNumber || undefined
    );
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function contestLeaderboardTabHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getContestLeaderboardTab(Number(req.query.page || 1), Number(req.query.limit || 25));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function communityContributionsTabHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getCommunityContributionsTab(Number(req.query.page || 1), Number(req.query.limit || 25));
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getHodLeetCodeScoringHandler(_req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getLeetCodeScoringConfig();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function updateHodLeetCodeScoringHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await updateLeetCodeScoringConfig(req.user!.id, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function getMlRoteQuestionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    // Ensure the question exists (idempotent) before serving it to students
    await ensureMlRoteLearningQuestion();
    const questionId = await getMlRoteQuestionId();
    if (!questionId) throw new ApiError("ML Rote Learning question not found", 404);

    // Reuse the student-facing problem resolver which strips hidden test cases
    const problem = await prisma.question.findUnique({
      where: { id: questionId },
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        inputFormat: true,
        outputFormat: true,
        constraints: true,
        difficulty: true,
        marks: true,
        maxMarks: true,
        isPublished: true,
        isApproved: true,
        supportedLanguages: true,
        evaluationMethod: true,
        evaluationTolerance: true,
        maxTimeLimit: true,
        maxMemoryLimit: true,
        // starterCode/reference solutions are never returned to students.
        subject: { select: { id: true, code: true, name: true } },
        testCases: {
          where: { isHidden: false },
          orderBy: { orderIndex: "asc" },
          select: { id: true, input: true, expectedOutput: true, isSample: true, scoreWeight: true, orderIndex: true, marks: true },
        },
      },
    });
    if (!problem) throw new ApiError("ML Rote Learning question not found", 404);

    const publicTestCases = problem.testCases.map((tc) => ({
      id: tc.id,
      input: tc.input ?? "",
      expectedOutput: tc.expectedOutput ?? "",
      marks: Number(tc.marks ?? tc.scoreWeight ?? 5),
      isSample: tc.isSample,
      orderIndex: tc.orderIndex,
    }));

    res.json({
      success: true,
      data: {
        id: problem.id,
        title: problem.title,
        slug: problem.slug,
        description: problem.description,
        inputFormat: problem.inputFormat,
        outputFormat: problem.outputFormat,
        constraints: problem.constraints,
        difficulty: problem.difficulty,
        marks: Number(problem.marks ?? problem.maxMarks ?? 40),
        maxMarks: Number(problem.maxMarks ?? problem.marks ?? 40),
        points: Number(problem.maxMarks ?? problem.marks ?? 40),
        supportedLanguages: problem.supportedLanguages,
        evaluationMethod: problem.evaluationMethod,
        category: problem.subject?.name || "Machine Learning Lab",
        subjectCode: problem.subject?.code || "ML",
        subjectName: problem.subject?.name || "Machine Learning Lab",
        // starterCode/reference solutions are never returned to students.
        testCases: publicTestCases,
        isPublished: problem.isPublished,
        totalTestCases: problem.testCases.length,
        hiddenTestCaseCount: 5, // TC04-TC08 are hidden; never exposed to students
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function facultyAnalyticsOverviewHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getFacultyAnalyticsOverview(req.user!.id, {
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      semester: req.query.semester ? Number(req.query.semester) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      experimentId: req.query.experimentId ? String(req.query.experimentId) : undefined,
      facultyId: req.query.facultyId ? String(req.query.facultyId) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function facultyExperimentStudentsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getFacultyExperimentStudents(req.user!.id, req.params.experimentId, {
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      status: req.query.status ? String(req.query.status) : undefined,
      facultyId: req.query.facultyId ? String(req.query.facultyId) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function addAcademicSupportNoteHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const { registrationNumber, actionTaken, note } = req.body || {};
    if (!registrationNumber) throw new ApiError("registrationNumber is required", 400);
    const data = await addAcademicSupportNote(req.user!.id, String(registrationNumber), {
      actionTaken: String(actionTaken || "Follow-up"),
      note: String(note || ""),
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function student360ProfileHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getStudent360Profile(req.user!.id, req.user!.role, req.params.registrationNumber);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function facultyReminderHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await previewAndSendFacultyReminder(req.user!.id, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodAcademicIntelligenceHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodAcademicIntelligence({
      academicYear: req.query.academicYear ? String(req.query.academicYear) : undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      semester: req.query.semester ? Number(req.query.semester) : undefined,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      facultyId: req.query.facultyId ? String(req.query.facultyId) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodExperimentMatrixHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodExperimentMatrix({
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      facultyId: req.query.facultyId ? String(req.query.facultyId) : undefined,
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 25,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodAcademicSupportAlertsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodAcademicSupportAlerts({
      completionThreshold: req.query.completionThreshold ? Number(req.query.completionThreshold) : 50,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodAcademicSupportAlertActionHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await updateAcademicSupportAlertAction(req.user!.id, {
      alertId: String(req.body?.alertId || ""),
      action: req.body?.action,
      note: req.body?.note ? String(req.body.note) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodAcademicIntelligenceExportHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const fmt = String(req.query.format || "csv").toLowerCase();
    const format: "csv" | "xlsx" | "pdf" = fmt === "xlsx" ? "xlsx" : fmt === "pdf" ? "pdf" : "csv";
    const file = await exportHodAcademicIntelligence(format, {
      academicYear: req.query.academicYear ? String(req.query.academicYear) : undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      semester: req.query.semester ? Number(req.query.semester) : undefined,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      facultyId: req.query.facultyId ? String(req.query.facultyId) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
    });
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) {
    next(err);
  }
}

export async function hodDataIntegrityReportHandler(_req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getDataIntegrityReport();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodDataIntegrityRepairHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const action = req.body?.action;
    if (!action) throw new ApiError("Repair action is required", 400);
    const data = await runSafeDataRepair(req.user!.id, action);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodLanguageAnalyticsHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodLanguageAnalytics({
      language: req.query.language ? String(req.query.language) : undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      semester: req.query.semester ? Number(req.query.semester) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      activityType: req.query.activityType ? String(req.query.activityType) : undefined,
      startDate: req.query.startDate ? String(req.query.startDate) : undefined,
      endDate: req.query.endDate ? String(req.query.endDate) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function hodLanguageAnalyticsExportHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const file = await exportLanguageAnalyticsCsv({
      language: req.query.language ? String(req.query.language) : undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      semester: req.query.semester ? Number(req.query.semester) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      group: req.query.group ? String(req.query.group) : undefined,
      activityType: req.query.activityType ? String(req.query.activityType) : undefined,
      startDate: req.query.startDate ? String(req.query.startDate) : undefined,
      endDate: req.query.endDate ? String(req.query.endDate) : undefined,
    });
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) {
    next(err);
  }
}

export async function hodFacultyWorkloadHandler(_req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getHodFacultyWorkload();
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function internalMarksWorkspaceHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getInternalMarksWorkspace(req.user!.id, req.user!.role, {
      academicYear: req.query.academicYear ? String(req.query.academicYear) : undefined,
      year: req.query.year ? Number(req.query.year) : undefined,
      semester: req.query.semester ? Number(req.query.semester) : undefined,
      subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
      section: req.query.section ? String(req.query.section) : undefined,
      groupName: req.query.groupName ? String(req.query.groupName) : undefined,
      assessmentId: req.query.assessmentId ? String(req.query.assessmentId) : undefined,
      facultyId: req.query.facultyId ? String(req.query.facultyId) : undefined,
      search: req.query.search ? String(req.query.search) : undefined,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function internalMarksCriteriaHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await upsertAssessmentCriteria(req.user!.id, req.user!.role, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function internalMarksBulkSaveHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await saveInternalMarksBulk(req.user!.id, req.user!.role, req.body || {});
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function studentInternalMarksHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const data = await getStudentPublishedInternalMarks(req.user!.id);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function exportInternalMarksHandler(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    const format = String(req.query.format || "excel").toLowerCase() === "pdf" ? "pdf" : "excel";
    const file = await exportInternalMarksBuffer(
      req.user!.id,
      req.user!.role,
      {
        academicYear: req.query.academicYear ? String(req.query.academicYear) : undefined,
        year: req.query.year ? Number(req.query.year) : undefined,
        semester: req.query.semester ? Number(req.query.semester) : undefined,
        subjectCode: req.query.subjectCode ? String(req.query.subjectCode) : undefined,
        section: req.query.section ? String(req.query.section) : undefined,
        groupName: req.query.groupName ? String(req.query.groupName) : undefined,
        assessmentId: req.query.assessmentId ? String(req.query.assessmentId) : undefined,
        facultyId: req.query.facultyId ? String(req.query.facultyId) : undefined,
      },
      format
    );
    res.setHeader("Content-Type", file.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) {
    next(err);
  }
}
