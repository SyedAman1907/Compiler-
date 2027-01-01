import { Prisma, LabRecordEntryStatus, LabRecordEntryApprovalStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";
import { formatFacultyName } from "../utils/formatters";

/**
 * Ensure a LaboratoryRecord exists for the given student + lab allocation.
 * Additive: create-if-missing, never overwrite official data.
 */
async function ensureLaboratoryRecord(
  studentMasterId: string,
  labAllocationId: string,
  subjectCode: string,
  subjectName: string,
  academicYear: string,
  semester: number
) {
  const [record] = await prisma.$transaction([
    prisma.laboratoryRecord.findUnique({
      where: {
        labAllocationId_academicYear_semester: {
          labAllocationId,
          academicYear,
          semester,
        },
      },
    }),
  ]);
  if (record) return record;

  return prisma.laboratoryRecord.create({
    data: {
      studentMasterId,
      labAllocationId,
      subjectCode,
      subjectName,
      academicYear,
      semester,
      totalPrograms: 0,
      completedPrograms: 0,
      pendingPrograms: 0,
      failedPrograms: 0,
      completionPct: 0,
      completionStatus: "IN_PROGRESS",
      pdfStatus: "NOT_ELIGIBLE",
      approvalStatus: "PENDING",
    },
  });
}

/**
 * Auto-create a LabRecordEntry when a submission is ACCEPTED.
 * Called from submission.service.processSubmissionAsync after a submission is marked ACCEPTED.
 * Idempotent: if an entry already exists for the experiment, it updates the source code / output
 * only when the entry is still in DRAFT state (student hasn't submitted for review yet).
 */
export async function autoCreateLabRecordEntry(params: {
  submissionId: string;
  userId: string;
  problemId: string;
  code: string;
  language: string;
  obtainedMarks: number;
  passedTestCases: number;
  totalTestCases: number;
  executionTime?: number | null;
  memoryUsed?: number | null;
  stdout?: string | null;
  stderr?: string | null;
}) {
  const { submissionId, userId, problemId, code, obtainedMarks, passedTestCases, totalTestCases } = params;

  // Fetch submission with lab allocation + student info
  const submission = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      labAllocation: {
        include: {
          student: true,
          faculty: true,
        },
      },
      problem: true,
      question: true,
    },
  });
  if (!submission) {
    logger.warn("[LabRecordEntry] Submission not found for auto-creation", { submissionId });
    return null;
  }
  if (submission.status !== "ACCEPTED") {
    return null;
  }

  const alloc = submission.labAllocation;
  if (!alloc) {
    logger.warn("[LabRecordEntry] Submission has no lab allocation", { submissionId });
    return null;
  }

  const student = alloc.student;
  if (!student) {
    logger.warn("[LabRecordEntry] Lab allocation has no student", { submissionId });
    return null;
  }

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber: student.registrationNumber },
  });
  if (!studentMaster) {
    logger.warn("[LabRecordEntry] StudentMaster not found", {
      regNo: student.registrationNumber,
    });
    return null;
  }

  // Ensure parent LaboratoryRecord exists
  const labRecord = await ensureLaboratoryRecord(
    studentMaster.id,
    alloc.id,
    alloc.subjectCode,
    alloc.subjectName,
    alloc.academicYear,
    alloc.semester
  );

  // Determine experiment number from problem order within allocation
  const existingEntries = await prisma.labRecordEntry.findMany({
    where: { laboratoryRecordId: labRecord.id },
    select: { experimentNo: true },
  });
  const maxExperimentNo = existingEntries.reduce(
    (max, e) => Math.max(max, e.experimentNo),
    0
  );
  const nextExperimentNo = maxExperimentNo + 1;

  const problem = submission.problem ?? submission.question;
  const problemTitle = problem?.title || "Untitled Experiment";
  const problemStatement = problem?.description || null;

  // Check if a DRAFT entry already exists for this experiment (student may be refining)
  const existingEntry = await prisma.labRecordEntry.findFirst({
    where: {
      laboratoryRecordId: labRecord.id,
      experimentNo: nextExperimentNo,
    },
  });

  const testCaseResults = {
    passed: passedTestCases,
    total: totalTestCases,
    executionTimeMs: params.executionTime,
    memoryUsedKb: params.memoryUsed,
    stdout: params.stdout,
    stderr: params.stderr,
    submissionId,
    compilerScore: obtainedMarks,
    marksStatus: "NOT_ASSIGNED", // Faculty assigns official marks at end of session/day
    programStatus: "COMPLETED",
  };

  if (existingEntry && existingEntry.status === LabRecordEntryStatus.DRAFT) {
    // Auto-complete immediately upon ACCEPTED submission (no blocking faculty approval step).
    const updated = await prisma.labRecordEntry.update({
      where: { id: existingEntry.id },
      data: {
        experimentTitle: problemTitle,
        problemStatement,
        sourceCode: code,
        sampleInput: null,
        actualOutput: params.stdout ?? null,
        testCaseResults,
        result: "COMPLETED",
        status: LabRecordEntryStatus.SUBMITTED,
        entryApprovalStatus: LabRecordEntryApprovalStatus.APPROVED,
        submittedAt: new Date(),
        updatedAt: new Date(),
      },
    });
    await updateLabRecordCounters(labRecord.id);
    logger.info("[LabRecordEntry] Auto-completed entry from accepted submission", {
      entryId: updated.id,
      submissionId,
    });
    return updated;
  }

  // Create a new auto-completed entry (marks remain NOT_ASSIGNED until faculty allocates/publishes)
  const entry = await prisma.labRecordEntry.create({
    data: {
      laboratoryRecordId: labRecord.id,
      experimentNo: nextExperimentNo,
      experimentTitle: problemTitle,
      date: new Date(),
      aim: null,
      problemStatement,
      requiredTools: null,
      algorithm: null,
      sourceCode: code,
      sampleInput: null,
      actualOutput: params.stdout ?? null,
      testCaseResults,
      result: "COMPLETED",
      programmingMarks: 0,
      vivaMarks: 0,
      facultyRemarks: null,
      status: LabRecordEntryStatus.SUBMITTED,
      entryApprovalStatus: LabRecordEntryApprovalStatus.APPROVED,
      submittedAt: new Date(),
      version: 1,
    },
  });

  // Update parent record counters
  await updateLabRecordCounters(labRecord.id);

  logger.info("[LabRecordEntry] Auto-created entry from accepted submission", {
    entryId: entry.id,
    submissionId,
    experimentNo: nextExperimentNo,
  });

  return entry;
}

/**
 * Update parent LaboratoryRecord counters from its entries.
 */
async function updateLabRecordCounters(laboratoryRecordId: string) {
  const entries = await prisma.labRecordEntry.findMany({
    where: { laboratoryRecordId },
    select: {
      status: true,
      entryApprovalStatus: true,
      programmingMarks: true,
      vivaMarks: true,
    },
  });

  const totalPrograms = entries.length;
  const completedPrograms = entries.filter(
    (e) =>
      e.status === LabRecordEntryStatus.SUBMITTED ||
      e.status === LabRecordEntryStatus.APPROVED ||
      e.status === LabRecordEntryStatus.LOCKED
  ).length;
  const pendingPrograms = Math.max(0, totalPrograms - completedPrograms);
  const failedPrograms = entries.filter((e) => e.status === LabRecordEntryStatus.DRAFT).length;
  const completionPct =
    totalPrograms > 0 ? Math.round((completedPrograms / totalPrograms) * 100) : 0;

  const allApproved = totalPrograms > 0 && completedPrograms === totalPrograms;
  const eligibleForPdf = totalPrograms > 0 && completedPrograms / totalPrograms > 0.7;

  await prisma.laboratoryRecord.update({
    where: { id: laboratoryRecordId },
    data: {
      totalPrograms,
      completedPrograms,
      pendingPrograms,
      failedPrograms,
      completionPct,
      completionStatus: allApproved ? "COMPLETED" : "IN_PROGRESS",
      pdfStatus: eligibleForPdf ? "READY" : "NOT_ELIGIBLE",
      approvalStatus: allApproved ? "APPROVED" : "PENDING",
    },
  });
}

/**
 * Student: create or update a draft entry.
 */
export async function createOrUpdateEntry(
  studentUserId: string,
  labRecordId: string,
  input: {
    experimentNo: number;
    experimentTitle: string;
    aim?: string | null;
    problemStatement?: string | null;
    requiredTools?: string | null;
    algorithm?: string | null;
    sourceCode?: string | null;
    sampleInput?: string | null;
    actualOutput?: string | null;
    result?: string | null;
  }
) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    select: { id: true, user: { select: { registrationNumber: true } } },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

  const record = await prisma.laboratoryRecord.findUnique({
    where: { id: labRecordId },
    select: { id: true, studentMasterId: true },
  });
  if (!record) throw new ApiError("Laboratory record not found", 404);
  if (record.studentMasterId !== student.id) {
    // Match by registration number via studentMaster
    const studentMaster = await prisma.studentMaster.findUnique({
      where: { id: record.studentMasterId },
      select: { id: true, registrationNumber: true },
    });
    if (!studentMaster || studentMaster.registrationNumber !== student.user?.registrationNumber) {
      throw new ApiError("Not authorized to edit this laboratory record", 403);
    }
  }

  // Find existing entry
  const existing = await prisma.labRecordEntry.findFirst({
    where: { laboratoryRecordId: labRecordId, experimentNo: input.experimentNo },
  });

  if (existing) {
    // Only allow editing if DRAFT or CORRECTION_REQUIRED
    if (
      existing.status !== LabRecordEntryStatus.DRAFT &&
      existing.status !== LabRecordEntryStatus.CORRECTION_REQUIRED
    ) {
      throw new ApiError(
        `Entry is ${existing.status} and cannot be edited`,
        403
      );
    }

    // Record version before change
    await prisma.labRecordVersion.create({
      data: {
        entryId: existing.id,
        versionNo: existing.version,
        changedFields: {
          experimentTitle: existing.experimentTitle,
          aim: existing.aim,
          problemStatement: existing.problemStatement,
          sourceCode: existing.sourceCode,
          actualOutput: existing.actualOutput,
          result: existing.result,
        },
        changedBy: student.id,
      },
    });

    const updated = await prisma.labRecordEntry.update({
      where: { id: existing.id },
      data: {
        experimentTitle: input.experimentTitle,
        aim: input.aim ?? null,
        problemStatement: input.problemStatement ?? null,
        requiredTools: input.requiredTools ?? null,
        algorithm: input.algorithm ?? null,
        sourceCode: input.sourceCode ?? null,
        sampleInput: input.sampleInput ?? null,
        actualOutput: input.actualOutput ?? null,
        result: input.result ?? null,
        status: existing.status === LabRecordEntryStatus.CORRECTION_REQUIRED
          ? LabRecordEntryStatus.DRAFT
          : existing.status,
        entryApprovalStatus: LabRecordEntryApprovalStatus.PENDING,
        version: existing.version + 1,
        reviewedAt: null,
        reviewedBy: null,
        reviewReason: null,
        updatedAt: new Date(),
      },
    });
    return updated;
  }

  // Create new entry
  const entry = await prisma.labRecordEntry.create({
    data: {
      laboratoryRecordId: labRecordId,
      experimentNo: input.experimentNo,
      experimentTitle: input.experimentTitle,
      date: new Date(),
      aim: input.aim ?? null,
      problemStatement: input.problemStatement ?? null,
      requiredTools: input.requiredTools ?? null,
      algorithm: input.algorithm ?? null,
      sourceCode: input.sourceCode ?? null,
      sampleInput: input.sampleInput ?? null,
      actualOutput: input.actualOutput ?? null,
      result: input.result ?? null,
      programmingMarks: 0,
      vivaMarks: 0,
      facultyRemarks: null,
      status: LabRecordEntryStatus.DRAFT,
      entryApprovalStatus: LabRecordEntryApprovalStatus.PENDING,
      version: 1,
    },
  });

  await updateLabRecordCounters(labRecordId);
  return entry;
}

/**
 * Student: submit a draft entry for faculty review.
 */
export async function submitEntryForReview(
  studentUserId: string,
  entryId: string
) {
  const student = await prisma.studentProfile.findUnique({
    where: { userId: studentUserId },
    select: { id: true },
  });
  if (!student) throw new ApiError("Student profile not found", 404);

  const entry = await prisma.labRecordEntry.findUnique({
    where: { id: entryId },
    include: { laboratoryRecord: true },
  });
  if (!entry) throw new ApiError("Entry not found", 404);
  if (entry.laboratoryRecord.studentMasterId !== student.id) {
    throw new ApiError("Not authorized to submit this entry", 403);
  }
  if (entry.status !== LabRecordEntryStatus.DRAFT) {
    throw new ApiError(`Entry is ${entry.status}, cannot submit for review`, 400);
  }

  const updated = await prisma.labRecordEntry.update({
    where: { id: entryId },
    data: {
      status: LabRecordEntryStatus.SUBMITTED,
      entryApprovalStatus: LabRecordEntryApprovalStatus.PENDING,
      submittedAt: new Date(),
      updatedAt: new Date(),
    },
  });

  await prisma.labRecordApproval.create({
    data: {
      entryId,
      status: LabRecordEntryApprovalStatus.PENDING,
      reason: "Submitted for faculty review",
    },
  });

  await updateLabRecordCounters(entry.laboratoryRecordId);

  logger.info("[LabRecordEntry] Entry submitted for review", {
    entryId,
    studentId: student.id,
  });

  return updated;
}

/**
 * Faculty: review an entry (approve / request corrections).
 */
export async function reviewEntry(
  facultyUserId: string,
  entryId: string,
  input: {
    action: "APPROVE" | "CORRECTION_REQUIRED";
    reason?: string | null;
    programmingMarks?: number;
    vivaMarks?: number;
    facultyRemarks?: string | null;
  }
) {
  const faculty = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    select: { id: true },
  });
  if (!faculty) throw new ApiError("Faculty profile not found", 404);

  const entry = await prisma.labRecordEntry.findUnique({
    where: { id: entryId },
    include: { laboratoryRecord: true },
  });
  if (!entry) throw new ApiError("Entry not found", 404);

  // Authorization: faculty must be assigned to the lab allocation
  const alloc = await prisma.labAllocation.findUnique({
    where: { id: entry.laboratoryRecord.labAllocationId },
    select: { id: true, facultyId: true },
  });
  if (!alloc || alloc.facultyId !== faculty.id) {
    throw new ApiError("Not authorized to review this entry", 403);
  }

  if (entry.status !== LabRecordEntryStatus.SUBMITTED) {
    throw new ApiError(`Entry is ${entry.status}, not awaiting review`, 400);
  }

  const isApprove = input.action === "APPROVE";
  const newStatus = isApprove
    ? LabRecordEntryStatus.APPROVED
    : LabRecordEntryStatus.CORRECTION_REQUIRED;
  const newApproval = isApprove
    ? LabRecordEntryApprovalStatus.APPROVED
    : LabRecordEntryApprovalStatus.CORRECTION_REQUIRED;

  // Record version before change
  await prisma.labRecordVersion.create({
    data: {
      entryId,
      versionNo: entry.version,
      changedFields: {
        status: entry.status,
        entryApprovalStatus: entry.entryApprovalStatus,
        programmingMarks: entry.programmingMarks,
        vivaMarks: entry.vivaMarks,
        facultyRemarks: entry.facultyRemarks,
      },
      changedBy: faculty.id,
    },
  });

  const updated = await prisma.labRecordEntry.update({
    where: { id: entryId },
    data: {
      status: newStatus,
      entryApprovalStatus: newApproval,
      facultyRemarks: input.facultyRemarks ?? null,
      programmingMarks:
        input.programmingMarks != null ? Math.max(0, input.programmingMarks) : entry.programmingMarks,
      vivaMarks: input.vivaMarks != null ? Math.max(0, input.vivaMarks) : entry.vivaMarks,
      reviewedAt: new Date(),
      reviewedBy: faculty.id,
      reviewReason: input.reason ?? null,
      version: entry.version + 1,
      updatedAt: new Date(),
    },
  });

  await prisma.labRecordApproval.create({
    data: {
      entryId,
      status: newApproval,
      approvedBy: faculty.id,
      approvedAt: new Date(),
      reason: input.reason ?? null,
    },
  });

  await updateLabRecordCounters(entry.laboratoryRecordId);

  logger.info("[LabRecordEntry] Entry reviewed by faculty", {
    entryId,
    action: input.action,
    facultyId: faculty.id,
  });

  return updated;
}

/**
 * Faculty: lock an approved entry (finalizes it, no further edits).
 */
export async function lockEntry(
  facultyUserId: string,
  entryId: string
) {
  const faculty = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    select: { id: true },
  });
  if (!faculty) throw new ApiError("Faculty profile not found", 404);

  const entry = await prisma.labRecordEntry.findUnique({
    where: { id: entryId },
    include: { laboratoryRecord: true },
  });
  if (!entry) throw new ApiError("Entry not found", 404);

  const alloc = await prisma.labAllocation.findUnique({
    where: { id: entry.laboratoryRecord.labAllocationId },
    select: { id: true, facultyId: true },
  });
  if (!alloc || alloc.facultyId !== faculty.id) {
    throw new ApiError("Not authorized to lock this entry", 403);
  }

  if (entry.status !== LabRecordEntryStatus.APPROVED) {
    throw new ApiError(`Only APPROVED entries can be locked, current: ${entry.status}`, 400);
  }

  const updated = await prisma.labRecordEntry.update({
    where: { id: entryId },
    data: {
      status: LabRecordEntryStatus.LOCKED,
      entryApprovalStatus: LabRecordEntryApprovalStatus.LOCKED,
      lockedAt: new Date(),
      lockedBy: faculty.id,
      updatedAt: new Date(),
    },
  });

  await updateLabRecordCounters(entry.laboratoryRecordId);

  logger.info("[LabRecordEntry] Entry locked by faculty", {
    entryId,
    facultyId: faculty.id,
  });

  return updated;
}

/**
 * Get all entries for a laboratory record (scoped by role).
 */
export async function getEntriesForRecord(
  laboratoryRecordId: string,
  userId: string,
  userRole: string
) {
  const record = await prisma.laboratoryRecord.findUnique({
    where: { id: laboratoryRecordId },
  });
  if (!record) throw new ApiError("Laboratory record not found", 404);

  // Authorization
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, registrationNumber: true, email: true },
  });
  if (!user) throw new ApiError("User not found", 404);

  // Fetch related records separately (LaboratoryRecord stores IDs, not Prisma relations)
  const [studentMaster, labAllocation] = await Promise.all([
    prisma.studentMaster.findUnique({
      where: { id: record.studentMasterId },
      select: { id: true, registrationNumber: true, fullName: true, section: true, group: true },
    }),
    prisma.labAllocation.findUnique({
      where: { id: record.labAllocationId },
      include: { faculty: true },
    }),
  ]);

  if (user.role === "STUDENT") {
    if (
      !studentMaster ||
      !user.registrationNumber ||
      studentMaster.registrationNumber !== user.registrationNumber
    ) {
      throw new ApiError("Not authorized to view this record's entries", 403);
    }
  } else if (user.role === "FACULTY") {
    const faculty = await prisma.facultyMaster.findFirst({
      where: { email: { equals: user.email, mode: "insensitive" } },
      select: { id: true },
    });
    if (!faculty || !labAllocation || labAllocation.facultyId !== faculty.id) {
      throw new ApiError("Not authorized to view this record's entries", 403);
    }
  }

  const entries = await prisma.labRecordEntry.findMany({
    where: { laboratoryRecordId },
    orderBy: { experimentNo: "asc" },
    include: {
      versions: { orderBy: { versionNo: "desc" }, take: 1 },
      approvals: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });

  return {
    record: {
      id: record.id,
      subjectCode: record.subjectCode,
      subjectName: record.subjectName,
      academicYear: record.academicYear,
      semester: record.semester,
      totalPrograms: record.totalPrograms,
      completedPrograms: record.completedPrograms,
      completionPct: record.completionPct,
      completionStatus: record.completionStatus,
      pdfStatus: record.pdfStatus,
      approvalStatus: record.approvalStatus,
      facultyName: labAllocation?.faculty
        ? formatFacultyName(labAllocation.faculty.title, labAllocation.faculty.fullName)
        : "Not Available",
    },
    entries: entries.map((e) => ({
      id: e.id,
      experimentNo: e.experimentNo,
      experimentTitle: e.experimentTitle,
      date: e.date,
      aim: e.aim,
      problemStatement: e.problemStatement,
      requiredTools: e.requiredTools,
      algorithm: e.algorithm,
      sourceCode: e.sourceCode,
      sampleInput: e.sampleInput,
      actualOutput: e.actualOutput,
      testCaseResults: e.testCaseResults,
      result: e.result,
      programmingMarks: e.programmingMarks,
      vivaMarks: e.vivaMarks,
      facultyRemarks: e.facultyRemarks,
      status: e.status,
      entryApprovalStatus: e.entryApprovalStatus,
      version: e.version,
      submittedAt: e.submittedAt,
      reviewedAt: e.reviewedAt,
      reviewReason: e.reviewReason,
      lockedAt: e.lockedAt,
      createdAt: e.createdAt,
      updatedAt: e.updatedAt,
      latestVersion: e.versions?.[0]?.versionNo || 1,
      latestApproval: e.approvals?.[0]?.status || "PENDING",
    })),
  };
}

/**
 * Get entries scoped for faculty review (their assigned allocations).
 */
export async function getEntriesForFacultyReview(
  facultyUserId: string,
  params: {
    labRecordId?: string;
    status?: string;
    search?: string;
  }
) {
  const faculty = await prisma.facultyProfile.findUnique({
    where: { userId: facultyUserId },
    select: { id: true },
  });
  if (!faculty) throw new ApiError("Faculty profile not found", 404);

  const allocs = await prisma.labAllocation.findMany({
    where: { facultyId: faculty.id, isActive: true },
    select: { id: true },
  });
  const allocIds = allocs.map((a) => a.id);

  const records = await prisma.laboratoryRecord.findMany({
    where: {
      labAllocationId: { in: allocIds },
      ...(params.labRecordId ? { id: params.labRecordId } : {}),
    },
    include: {
      entries: {
        where: params.status ? { status: params.status as any } : {},
        orderBy: { experimentNo: "asc" },
      },
    },
    orderBy: { updatedAt: "desc" },
  });

  // Fetch student masters separately (LaboratoryRecord stores IDs, not Prisma relations)
  const recordIds = records.map((r) => r.id);
  const studentMasters = await prisma.studentMaster.findMany({
    where: { id: { in: records.map((r) => r.studentMasterId) } },
    select: { id: true, registrationNumber: true, fullName: true, section: true, group: true },
  });
  const smMap = new Map(studentMasters.map((s) => [s.id, s]));

  const rows = [];
  for (const record of records) {
    const sm = smMap.get(record.studentMasterId);
    for (const entry of record.entries) {
      rows.push({
        entryId: entry.id,
        labRecordId: record.id,
        registrationNumber: sm?.registrationNumber || "",
        studentName: sm?.fullName || "",
        section: sm?.section || "",
        group: sm?.group || "",
        subjectCode: record.subjectCode,
        subjectName: record.subjectName,
        experimentNo: entry.experimentNo,
        experimentTitle: entry.experimentTitle,
        status: entry.status,
        entryApprovalStatus: entry.entryApprovalStatus,
        programmingMarks: entry.programmingMarks,
        vivaMarks: entry.vivaMarks,
        submittedAt: entry.submittedAt,
        reviewedAt: entry.reviewedAt,
        reviewReason: entry.reviewReason,
        createdAt: entry.createdAt,
      });
    }
  }

  if (params.search?.trim()) {
    const q = params.search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        r.registrationNumber.toLowerCase().includes(q) ||
        r.studentName.toLowerCase().includes(q) ||
        r.experimentTitle.toLowerCase().includes(q)
    );
  }
  return rows;
}
