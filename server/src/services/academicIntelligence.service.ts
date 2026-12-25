import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { cacheAside, invalidateCachePrefix } from "../lib/cache";
import { formatFacultyName } from "../utils/formatters";
import { isLegitimateLabExperiment } from "./labProgramLibrary.service";
import { evaluateLabRecordEligibility, enqueueLabRecordPdfGeneration } from "./labRecord.service";
import { syncSingleCodingProfile } from "./leetcodeSync.service";

export interface FacultyAnalyticsFilters {
  subjectCode?: string;
  year?: number;
  semester?: number;
  section?: string;
  group?: string;
  experimentId?: string;
  facultyId?: string;
}

export async function resolveFacultyMaster(userId: string, overrideFacultyId?: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: { facultyProfile: true },
  });
  if (!user) throw new ApiError("User not found", 404);

  if (overrideFacultyId && (user.role === "ADMIN" || user.role === "SUPER_ADMIN")) {
    const fm = await prisma.facultyMaster.findUnique({ where: { id: overrideFacultyId } });
    if (!fm) throw new ApiError("Faculty not found", 404);
    return { user, facultyMaster: fm };
  }

  let fm = await prisma.facultyMaster.findFirst({
    where: {
      OR: [
        { email: { equals: user.email, mode: "insensitive" } },
        ...(user.facultyProfile?.employeeId ? [{ employeeId: user.facultyProfile.employeeId }] : []),
      ],
    },
  });

  if (!fm && (user.role === "ADMIN" || user.role === "SUPER_ADMIN")) {
    fm = await prisma.facultyMaster.findFirst({ orderBy: { fullName: "asc" } });
  }

  return { user, facultyMaster: fm };
}

export async function getFacultyAnalyticsOverview(userId: string, filters: FacultyAnalyticsFilters = {}) {
  const { user, facultyMaster } = await resolveFacultyMaster(userId, filters.facultyId);
  if (!facultyMaster) {
    return {
      faculty: { fullName: user.fullName, employeeId: user.facultyProfile?.employeeId || "FACULTY", email: user.email },
      filters: { subjects: [], sections: [], groups: [], experiments: [] },
      summary: {
        totalAssignedStudents: 0,
        totalPublishedExperiments: 0,
        studentsCompletedAll: 0,
        studentsWithPending: 0,
        studentsNotAttempted: 0,
        studentsUnderEvaluation: 0,
        totalSubmissions: 0,
        acceptedSubmissions: 0,
        failedSubmissions: 0,
        averageLabMarks: null,
        averageCompletionPct: 0,
        attendancePct: null,
        eligibleForRecordDownload: 0,
        linkedLeetCodeCount: 0,
        activeStudentsCount: 0,
      },
      experiments: [],
      students: [],
      attentionStudents: [],
    };
  }

  const allocWhere: any = { facultyId: facultyMaster.id, isActive: true };
  if (filters.subjectCode) allocWhere.subjectCode = filters.subjectCode.toUpperCase();
  if (filters.year) allocWhere.academicYear = String(filters.year);
  if (filters.semester) allocWhere.semester = Number(filters.semester);
  if (filters.section) allocWhere.section = filters.section;
  if (filters.group) allocWhere.group = filters.group;

  const [allFacultyAllocs, filteredAllocs, subjects] = await Promise.all([
    prisma.labAllocation.findMany({
      where: { facultyId: facultyMaster.id, isActive: true },
      select: { subjectCode: true, subjectName: true, section: true, group: true },
    }),
    prisma.labAllocation.findMany({
      where: allocWhere,
      include: {
        student: {
          select: {
            id: true,
            registrationNumber: true,
            fullName: true,
            year: true,
            semester: true,
            section: true,
            group: true,
            email: true,
          },
        },
      },
      orderBy: [{ student: { registrationNumber: "asc" } }, { subjectCode: "asc" }],
    }),
    prisma.subject.findMany({
      where: { isLab: true },
      select: { id: true, code: true, name: true },
    }),
  ]);

  const subjectByCode = new Map(subjects.map((s) => [s.code.toUpperCase(), s]));
  const activeSubjectCodes = Array.from(new Set(filteredAllocs.map((a) => a.subjectCode.toUpperCase())));
  const activeSubjectIds = activeSubjectCodes
    .map((c) => subjectByCode.get(c)?.id)
    .filter((id): id is string => Boolean(id));

  const rawQuestions = activeSubjectIds.length
    ? await prisma.question.findMany({
        where: {
          subjectId: { in: activeSubjectIds },
          isPublished: true,
          isApproved: true,
          ...(filters.experimentId ? { id: filters.experimentId } : {}),
        },
        select: {
          id: true,
          title: true,
          slug: true,
          subjectId: true,
          marks: true,
          maxMarks: true,
          difficulty: true,
          createdAt: true,
        },
        orderBy: { createdAt: "asc" },
      })
    : [];

  const experiments = rawQuestions.filter((q) => isLegitimateLabExperiment(q));
  const experimentIds = experiments.map((e) => e.id);
  const subjectCodeById = new Map(subjects.map((s) => [s.id, s.code.toUpperCase()]));

  const regNos = Array.from(new Set(filteredAllocs.map((a) => a.student.registrationNumber)));
  const studentMasterIds = Array.from(new Set(filteredAllocs.map((a) => a.studentId)));
  const allocIds = filteredAllocs.map((a) => a.id);

  const [users, labRecords, attendanceRows, supportNotes] = await Promise.all([
    regNos.length
      ? prisma.user.findMany({
          where: { registrationNumber: { in: regNos }, deletedAt: null },
          select: {
            id: true,
            registrationNumber: true,
            lastLoginAt: true,
            studentProfile: {
              select: {
                id: true,
                codingProfile: {
                  select: {
                    leetcodeUsername: true,
                    totalSolved: true,
                    codingPoints: true,
                    lastSyncStatus: true,
                    lastSyncedAt: true,
                  },
                },
              },
            },
          },
        })
      : Promise.resolve([]),
    allocIds.length
      ? prisma.laboratoryRecord.findMany({
          where: { labAllocationId: { in: allocIds } },
          select: {
            id: true,
            labAllocationId: true,
            subjectCode: true,
            completedPrograms: true,
            totalPrograms: true,
            completionPct: true,
            pdfStatus: true,
          },
        })
      : Promise.resolve([]),
    studentMasterIds.length
      ? prisma.attendance.findMany({
          where: {
            studentId: { in: usersOrEmpty(regNos) },
          },
          select: { studentId: true, status: true },
        }).catch(() => [])
      : Promise.resolve([]),
    prisma.auditLog.findMany({
      where: {
        actorId: user.id,
        action: "ACADEMIC_SUPPORT_NOTE",
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
  ]);

  const userByReg = new Map<string, (typeof users)[number]>();
  for (const u of users) {
    if (u.registrationNumber) userByReg.set(u.registrationNumber, u);
  }
  const userIds = users.map((u) => u.id);

  // Batch fetch academic submissions for these students & experiments (excludes unrestricted sandbox runs)
  const [submissions, realAttendanceRows] = await Promise.all([
    userIds.length && experimentIds.length
      ? prisma.submission.findMany({
          where: {
            userId: { in: userIds },
            questionId: { in: experimentIds },
          },
          select: {
            id: true,
            userId: true,
            questionId: true,
            status: true,
            obtainedMarks: true,
            score: true,
            language: true,
            submittedAt: true,
          },
          orderBy: { submittedAt: "asc" },
        })
      : Promise.resolve([]),
    userIds.length
      ? prisma.attendance.findMany({
          where: { studentId: { in: userIds } },
          select: { studentId: true, status: true },
        })
      : Promise.resolve([]),
  ]);
  void attendanceRows;

  // Group submissions by userId -> questionId
  const subsByUserExp = new Map<string, typeof submissions>();
  for (const s of submissions) {
    if (!s.questionId) continue;
    const key = `${s.userId}:${s.questionId}`;
    const arr = subsByUserExp.get(key) || [];
    arr.push(s);
    subsByUserExp.set(key, arr);
  }

  // Attendance per userId
  const attByUser = new Map<string, { present: number; total: number }>();
  for (const a of realAttendanceRows) {
    const cur = attByUser.get(a.studentId) || { present: 0, total: 0 };
    cur.total += 1;
    if (a.status === "PRESENT" || a.status === "LATE") cur.present += 1;
    attByUser.set(a.studentId, cur);
  }

  // Latest support note per regNo
  const noteByReg = new Map<string, { note: string; actionTaken: string; createdAt: Date }>();
  for (const n of supportNotes) {
    if (n.resourceId && !noteByReg.has(n.resourceId)) {
      const details = (n.details as any) || {};
      noteByReg.set(n.resourceId, {
        note: details.note || "",
        actionTaken: details.actionTaken || "Reviewed",
        createdAt: n.createdAt,
      });
    }
  }

  const recordByAlloc = new Map(labRecords.map((r) => [r.labAllocationId, r]));
  const fourteenDaysAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;

  // Deduplicate student view across filtered allocations
  const studentMap = new Map<string, any>();
  for (const alloc of filteredAllocs) {
    const reg = alloc.student.registrationNumber;
    const u = userByReg.get(reg);
    const subjExps = experiments.filter(
      (e) => e.subjectId && subjectCodeById.get(e.subjectId) === alloc.subjectCode.toUpperCase()
    );
    const existing = studentMap.get(reg) || {
      studentMasterId: alloc.student.id,
      userId: u?.id || null,
      registrationNumber: reg,
      studentName: alloc.student.fullName,
      section: alloc.student.section || "-",
      group: alloc.student.group,
      year: alloc.student.year,
      semester: alloc.student.semester,
      subjects: [] as string[],
      assignedExperiments: 0,
      completedExperiments: 0,
      pendingExperiments: 0,
      notAttemptedExperiments: 0,
      underEvaluationExperiments: 0,
      awardedMarks: null as number | null,
      maxMarks: 0,
      totalSubmissions: 0,
      acceptedSubmissions: 0,
      failedSubmissions: 0,
      lastSubmissionAt: null as Date | null,
      attendancePct: null as number | null,
      attendanceRecorded: 0,
      eligibleForPdf: false,
      pdfStatus: "NOT_ELIGIBLE",
      leetcodeLinked: Boolean(u?.studentProfile?.codingProfile?.leetcodeUsername),
      leetcodeUsername: u?.studentProfile?.codingProfile?.leetcodeUsername || null,
      leetcodeSolved: u?.studentProfile?.codingProfile?.totalSolved ?? 0,
      missingProfile: !alloc.student.email && !u?.studentProfile?.codingProfile?.leetcodeUsername,
      supportNote: noteByReg.get(reg) || null,
    };

    if (!existing.subjects.includes(alloc.subjectCode)) {
      existing.subjects.push(alloc.subjectCode);
    }

    for (const exp of subjExps) {
      existing.assignedExperiments += 1;
      const expMax = Number(exp.maxMarks || exp.marks || 10);
      existing.maxMarks += expMax;
      const exSubs = u ? subsByUserExp.get(`${u.id}:${exp.id}`) || [] : [];
      existing.totalSubmissions += exSubs.length;
      const accepted = exSubs.filter((s) => s.status === "ACCEPTED");
      const failed = exSubs.filter(
        (s) => s.status !== "ACCEPTED" && s.status !== "QUEUED" && s.status !== "PROCESSING"
      );
      const pendingEval = exSubs.filter(
        (s) => s.status === "QUEUED" || s.status === "PROCESSING"
      );
      existing.acceptedSubmissions += accepted.length;
      existing.failedSubmissions += failed.length;

      if (exSubs.length > 0) {
        const latest = exSubs[exSubs.length - 1];
        if (!existing.lastSubmissionAt || latest.submittedAt > existing.lastSubmissionAt) {
          existing.lastSubmissionAt = latest.submittedAt;
        }
      }

      if (accepted.length > 0) {
        existing.completedExperiments += 1;
        const bestMarks = Math.max(...accepted.map((s) => Number(s.obtainedMarks ?? s.score ?? expMax)));
        existing.awardedMarks = (existing.awardedMarks ?? 0) + bestMarks;
      } else if (pendingEval.length > 0) {
        existing.underEvaluationExperiments += 1;
        existing.pendingExperiments += 1;
      } else if (exSubs.length === 0) {
        existing.notAttemptedExperiments += 1;
        existing.pendingExperiments += 1;
      } else {
        existing.pendingExperiments += 1;
      }
    }

    if (u) {
      const att = attByUser.get(u.id);
      if (att && att.total > 0) {
        existing.attendanceRecorded = att.total;
        existing.attendancePct = Math.round((att.present / att.total) * 100);
      }
    }

    const rec = recordByAlloc.get(alloc.id);
    if (rec) {
      const elig = evaluateLabRecordEligibility(rec.completedPrograms, rec.totalPrograms);
      if (elig.eligible) existing.eligibleForPdf = true;
      existing.pdfStatus = rec.pdfStatus;
    }

    studentMap.set(reg, existing);
  }

  const students = Array.from(studentMap.values()).map((st) => {
    const completionPct =
      st.assignedExperiments > 0
        ? Math.min(100, Math.round((st.completedExperiments / st.assignedExperiments) * 100))
        : 0;
    const elig = evaluateLabRecordEligibility(st.completedExperiments, st.assignedExperiments);
    return {
      ...st,
      completionPct,
      eligibleForPdf: st.eligibleForPdf || elig.eligible,
      isActiveRecently: Boolean(st.lastSubmissionAt && new Date(st.lastSubmissionAt).getTime() >= fourteenDaysAgo),
    };
  });

  // Experiment-wise analytics (Phases 5 & 12)
  const experimentStats = experiments.map((exp, idx) => {
    const subjCode = exp.subjectId ? subjectCodeById.get(exp.subjectId) || "" : "";
    const assignedAllocs = filteredAllocs.filter((a) => a.subjectCode.toUpperCase() === subjCode);
    const uniqueRegs = Array.from(new Set(assignedAllocs.map((a) => a.student.registrationNumber)));

    let uniqueAttempted = 0;
    let uniqueCompleted = 0;
    let underEvaluation = 0;
    let notAttempted = 0;
    let firstAttemptAccepted = 0;
    let totalAttemptsToAccept = 0;
    let totalSubCount = 0;
    let acceptedSubCount = 0;
    const marksValues: number[] = [];
    const errorBreakdown: Record<string, number> = {};
    const expMax = Number(exp.maxMarks || exp.marks || 10);

    for (const reg of uniqueRegs) {
      const u = userByReg.get(reg);
      const exSubs = u ? subsByUserExp.get(`${u.id}:${exp.id}`) || [] : [];
      if (exSubs.length === 0) {
        notAttempted += 1;
        continue;
      }
      uniqueAttempted += 1;
      totalSubCount += exSubs.length;
      for (const s of exSubs) {
        if (s.status === "ACCEPTED") acceptedSubCount += 1;
        else errorBreakdown[s.status] = (errorBreakdown[s.status] || 0) + 1;
      }
      if (exSubs[0].status === "ACCEPTED") firstAttemptAccepted += 1;

      const firstAccIdx = exSubs.findIndex((s) => s.status === "ACCEPTED");
      if (firstAccIdx !== -1) {
        uniqueCompleted += 1;
        totalAttemptsToAccept += firstAccIdx + 1;
        const best = Math.max(
          ...exSubs.filter((s) => s.status === "ACCEPTED").map((s) => Number(s.obtainedMarks ?? s.score ?? expMax))
        );
        marksValues.push(best);
      } else if (
        exSubs.some((s) => s.status === "QUEUED" || s.status === "PROCESSING")
      ) {
        underEvaluation += 1;
      }
    }

    const assignedStudents = uniqueRegs.length;
    const pendingStudents = Math.max(0, assignedStudents - uniqueCompleted);

    return {
      experimentNumber: idx + 1,
      experimentId: exp.id,
      title: exp.title,
      subjectCode: subjCode,
      difficulty: exp.difficulty,
      maxMarks: expMax,
      assignedStudents,
      uniqueAttempted,
      uniqueCompleted,
      pendingStudents,
      underEvaluationStudents: underEvaluation,
      notAttemptedStudents: notAttempted,
      avgAwardedMarks:
        marksValues.length > 0
          ? Number((marksValues.reduce((a, b) => a + b, 0) / marksValues.length).toFixed(1))
          : null,
      firstAttemptAcceptanceRate:
        uniqueAttempted > 0 ? Math.round((firstAttemptAccepted / uniqueAttempted) * 100) : 0,
      acceptanceRate:
        totalSubCount > 0 ? Math.round((acceptedSubCount / totalSubCount) * 100) : 0,
      completionPct:
        assignedStudents > 0 ? Math.round((uniqueCompleted / assignedStudents) * 100) : 0,
      avgAttemptsBeforeAcceptance:
        uniqueCompleted > 0 ? Number((totalAttemptsToAccept / uniqueCompleted).toFixed(1)) : null,
      errorBreakdown,
    };
  });

  // Students needing attention (Phase 9)
  const attentionStudents = students
    .map((st) => {
      const reasons: string[] = [];
      if (st.assignedExperiments > 0 && st.notAttemptedExperiments === st.assignedExperiments) {
        reasons.push("Assigned experiments not attempted");
      } else if (st.pendingExperiments >= 2) {
        reasons.push(`${st.pendingExperiments} pending experiments`);
      }
      if (st.assignedExperiments > 0 && st.completionPct < 50) {
        reasons.push(`Low completion (${st.completionPct}%)`);
      }
      if (st.failedSubmissions >= 3 && st.completedExperiments === 0) {
        reasons.push(`${st.failedSubmissions} unsuccessful submissions`);
      }
      if (st.attendancePct !== null && st.attendancePct < 75) {
        reasons.push(`Attendance below 75% (${st.attendancePct}%)`);
      }
      if (st.assignedExperiments > 0 && !st.isActiveRecently) {
        reasons.push("No academic activity in last 14 days");
      }
      if (st.missingProfile) {
        reasons.push("Missing profile contact / LeetCode link");
      }
      return { ...st, reasons };
    })
    .filter((st) => st.reasons.length > 0);

  const marksStudents = students.filter((s) => s.awardedMarks !== null);
  const attStudents = students.filter((s) => s.attendancePct !== null);

  return {
    faculty: {
      id: facultyMaster.id,
      fullName: formatFacultyName(facultyMaster.title, facultyMaster.fullName),
      employeeId: facultyMaster.employeeId,
      email: facultyMaster.email,
      department: facultyMaster.department || "CSE",
    },
    filters: {
      subjects: Array.from(new Set(allFacultyAllocs.map((a) => a.subjectCode))),
      sections: Array.from(new Set(allFacultyAllocs.map((a) => a.section).filter(Boolean))),
      groups: Array.from(new Set(allFacultyAllocs.map((a) => a.group).filter(Boolean))),
      experiments: experiments.map((e, i) => ({ id: e.id, number: i + 1, title: e.title })),
    },
    summary: {
      totalAssignedStudents: students.length,
      totalPublishedExperiments: experiments.length,
      studentsCompletedAll: students.filter((s) => s.assignedExperiments > 0 && s.pendingExperiments === 0).length,
      studentsWithPending: students.filter((s) => s.pendingExperiments > 0).length,
      studentsNotAttempted: students.filter((s) => s.assignedExperiments > 0 && s.totalSubmissions === 0).length,
      studentsUnderEvaluation: students.filter((s) => s.underEvaluationExperiments > 0).length,
      totalSubmissions: students.reduce((acc, s) => acc + s.totalSubmissions, 0),
      acceptedSubmissions: students.reduce((acc, s) => acc + s.acceptedSubmissions, 0),
      failedSubmissions: students.reduce((acc, s) => acc + s.failedSubmissions, 0),
      averageLabMarks:
        marksStudents.length > 0
          ? Number((marksStudents.reduce((acc, s) => acc + (s.awardedMarks || 0), 0) / marksStudents.length).toFixed(1))
          : null,
      averageCompletionPct:
        students.length > 0
          ? Math.round(students.reduce((acc, s) => acc + s.completionPct, 0) / students.length)
          : 0,
      attendancePct:
        attStudents.length > 0
          ? Math.round(attStudents.reduce((acc, s) => acc + (s.attendancePct || 0), 0) / attStudents.length)
          : null,
      eligibleForRecordDownload: students.filter((s) => s.eligibleForPdf).length,
      linkedLeetCodeCount: students.filter((s) => s.leetcodeLinked).length,
      activeStudentsCount: students.filter((s) => s.isActiveRecently).length,
    },
    experiments: experimentStats,
    students,
    attentionStudents,
  };
}

function usersOrEmpty(arr: string[]) {
  return arr;
}

export async function getFacultyExperimentStudents(
  userId: string,
  experimentId: string,
  filters: { subjectCode?: string; section?: string; group?: string; status?: string; facultyId?: string } = {}
) {
  const { facultyMaster } = await resolveFacultyMaster(userId, filters.facultyId);
  if (!facultyMaster) throw new ApiError("Faculty allocation context not found", 404);

  const exp = await prisma.question.findUnique({
    where: { id: experimentId },
    select: { id: true, title: true, subjectId: true, marks: true, maxMarks: true, subject: { select: { code: true, name: true } } },
  });
  if (!exp) throw new ApiError("Experiment not found", 404);

  const subjCode = exp.subject?.code?.toUpperCase();
  const allocWhere: any = {
    facultyId: facultyMaster.id,
    isActive: true,
    ...(subjCode ? { subjectCode: subjCode } : {}),
    ...(filters.section ? { section: filters.section } : {}),
    ...(filters.group ? { group: filters.group as any } : {}),
  };
  const allocs = await prisma.labAllocation.findMany({
    where: allocWhere,
    include: {
      student: {
        select: { id: true, registrationNumber: true, fullName: true, section: true, group: true },
      },
    },
    orderBy: { student: { registrationNumber: "asc" } },
  });

  const regNos = Array.from(new Set(allocs.map((a) => a.student.registrationNumber)));
  const users = regNos.length
    ? await prisma.user.findMany({
        where: { registrationNumber: { in: regNos }, deletedAt: null },
        select: { id: true, registrationNumber: true },
      })
    : [];
  const userByReg = new Map(users.map((u) => [u.registrationNumber!, u.id]));
  const userIds = users.map((u) => u.id);

  const subs = userIds.length
    ? await prisma.submission.findMany({
        where: { userId: { in: userIds }, questionId: experimentId },
        orderBy: { submittedAt: "asc" },
        select: {
          id: true,
          userId: true,
          status: true,
          obtainedMarks: true,
          score: true,
          language: true,
          code: true,
          submittedAt: true,
        },
      })
    : [];

  const subsByUser = new Map<string, typeof subs>();
  for (const s of subs) {
    const arr = subsByUser.get(s.userId) || [];
    arr.push(s);
    subsByUser.set(s.userId, arr);
  }

  const maxMarks = Number(exp.maxMarks || exp.marks || 10);
  const seen = new Set<string>();
  const rows: any[] = [];

  for (const a of allocs) {
    const reg = a.student.registrationNumber;
    if (seen.has(reg)) continue;
    seen.add(reg);
    const uid = userByReg.get(reg);
    const uSubs = uid ? subsByUser.get(uid) || [] : [];
    const latest = uSubs.length > 0 ? uSubs[uSubs.length - 1] : null;
    const accepted = uSubs.filter((s) => s.status === "ACCEPTED");
    const pendingEval = uSubs.some(
      (s) => s.status === "QUEUED" || s.status === "PROCESSING"
    );

    // Mutually consistent status: once completed, a later failed attempt does NOT downgrade completionStatus
    const completionStatus =
      accepted.length > 0
        ? "COMPLETED"
        : pendingEval
        ? "UNDER_EVALUATION"
        : uSubs.length === 0
        ? "NOT_ATTEMPTED"
        : "PENDING";

    const awardedMarks =
      accepted.length > 0
        ? Math.max(...accepted.map((s) => Number(s.obtainedMarks ?? s.score ?? maxMarks)))
        : null;

    rows.push({
      sNo: rows.length + 1,
      registrationNumber: reg,
      studentName: a.student.fullName,
      section: a.student.section || "-",
      group: a.student.group,
      attemptCount: uSubs.length,
      latestVerdict: latest?.status || "NOT_ATTEMPTED",
      completionStatus,
      awardedMarks,
      maxMarks,
      lastSubmissionDate: latest?.submittedAt || null,
      latestSubmissionId: latest?.id || null,
      latestCode: latest?.code || null,
      latestLanguage: latest?.language || null,
    });
  }

  const statusFilter = (filters.status || "").toUpperCase();
  const filteredRows = statusFilter
    ? rows.filter((r) => {
        if (statusFilter === "FAILED_LATEST") {
          return r.latestVerdict !== "ACCEPTED" && r.latestVerdict !== "NOT_ATTEMPTED";
        }
        return r.completionStatus === statusFilter;
      })
    : rows;

  return {
    experiment: { id: exp.id, title: exp.title, subjectCode: subjCode, maxMarks },
    students: filteredRows.map((r, i) => ({ ...r, sNo: i + 1 })),
  };
}

export async function addAcademicSupportNote(
  actorUserId: string,
  registrationNumber: string,
  payload: { actionTaken: string; note: string }
) {
  const { facultyMaster } = await resolveFacultyMaster(actorUserId);
  if (facultyMaster) {
    const owns = await prisma.labAllocation.findFirst({
      where: {
        facultyId: facultyMaster.id,
        isActive: true,
        student: { registrationNumber },
      },
      select: { id: true },
    });
    if (!owns) throw new ApiError("Student is not in your assigned allocations", 403);
  }
  const created = await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: "ACADEMIC_SUPPORT_NOTE",
      resource: "StudentMaster",
      resourceId: registrationNumber,
      details: {
        actionTaken: (payload.actionTaken || "Follow-up").slice(0, 120),
        note: (payload.note || "").slice(0, 1000),
      },
    },
  });
  return created;
}

export async function getStudent360Profile(
  actorUserId: string,
  actorRole: string,
  registrationNumber: string
) {
  const regNo = registrationNumber.trim().toUpperCase();
  const upperRole = String(actorRole).toUpperCase();

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber: regNo },
  });
  if (!studentMaster) throw new ApiError("Official student record not found", 404);

  if (upperRole === "STUDENT") {
    const self = await prisma.user.findUnique({
      where: { id: actorUserId },
      select: { registrationNumber: true },
    });
    if (self?.registrationNumber?.toUpperCase() !== regNo) {
      throw new ApiError("Unauthorized to view another student's 360 profile", 403);
    }
  } else if (upperRole === "FACULTY") {
    const { facultyMaster } = await resolveFacultyMaster(actorUserId);
    const owns = facultyMaster
      ? await prisma.labAllocation.findFirst({
          where: { facultyId: facultyMaster.id, studentId: studentMaster.id, isActive: true },
          select: { id: true },
        })
      : null;
    if (!owns) {
      throw new ApiError("Student is not assigned to your laboratory allocations", 403);
    }
  }

  const [allocations, user] = await Promise.all([
    prisma.labAllocation.findMany({
      where: { studentId: studentMaster.id, isActive: true },
      include: { faculty: true },
      orderBy: { subjectCode: "asc" },
    }),
    prisma.user.findFirst({
      where: { registrationNumber: regNo, deletedAt: null },
      include: {
        codingStreaks: true,
        studentProfile: {
          include: {
            codingProfile: {
              include: { syncHistory: { orderBy: { syncedAt: "desc" }, take: 12 } },
            },
          },
        },
      },
    }),
  ]);

  const userId = user?.id;
  const studentProfileId = user?.studentProfile?.id;
  const [submissions, acceptedUniqueSubs, attendanceRows, labRecords, battleParts, contestRegs, forumTopics] =
    await Promise.all([
      userId
        ? prisma.submission.findMany({
            where: { userId },
            orderBy: { submittedAt: "desc" },
            take: 100,
            select: {
              id: true,
              language: true,
              status: true,
              score: true,
              obtainedMarks: true,
              questionId: true,
              problemId: true,
              submittedAt: true,
              question: { select: { title: true } },
              problem: { select: { title: true } },
            },
          })
        : Promise.resolve([]),
      userId
        ? prisma.submission.findMany({
            where: { userId, status: "ACCEPTED" },
            select: { questionId: true, problemId: true },
          })
        : Promise.resolve([]),
      studentProfileId
        ? prisma.attendance.findMany({
            where: { studentId: studentProfileId },
            select: { status: true, markedAt: true },
            orderBy: { markedAt: "desc" },
          })
        : Promise.resolve([]),
      prisma.laboratoryRecord.findMany({
        where: { studentMasterId: studentMaster.id },
      }),
      userId
        ? prisma.battleParticipant.findMany({
            where: { userId },
            include: { battle: { select: { status: true, winnerId: true } } },
          })
        : Promise.resolve([]),
      userId ? prisma.contestRegistration.count({ where: { userId } }) : Promise.resolve(0),
      userId ? prisma.forumTopic.count({ where: { authorId: userId, isHidden: false } }) : Promise.resolve(0),
    ]);

  const uniqueSolvedSet = new Set<string>();
  for (const s of acceptedUniqueSubs) {
    if (s.questionId) uniqueSolvedSet.add(`Q:${s.questionId}`);
    else if (s.problemId) uniqueSolvedSet.add(`P:${s.problemId}`);
  }
  const solvedCount = uniqueSolvedSet.size;
  const cp = user?.studentProfile?.codingProfile;
  const languagesUsed = Array.from(new Set(submissions.map((s) => s.language)));
  const acceptedSubs = submissions.filter((s) => s.status === "ACCEPTED");
  const attPresent = attendanceRows.filter((a) => a.status === "PRESENT" || a.status === "LATE").length;

  const isStaffViewer = upperRole === "FACULTY" || upperRole === "ADMIN" || upperRole === "SUPER_ADMIN";
  const officialEmail = `${studentMaster.registrationNumber.toLowerCase()}@rgmcet.edu.in`;
  const langAcceptedCounts = new Map<string, number>();
  const langTotalCounts = new Map<string, number>();
  for (const s of submissions) {
    const l = String(s.language || "OTHER").toUpperCase();
    langTotalCounts.set(l, (langTotalCounts.get(l) || 0) + 1);
    if (s.status === "ACCEPTED") {
      langAcceptedCounts.set(l, (langAcceptedCounts.get(l) || 0) + 1);
    }
  }
  const preferredLanguage =
    Array.from(langAcceptedCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
    Array.from(langTotalCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
    null;

  let draws = 0;
  let wins = 0;
  let losses = 0;
  for (const bp of battleParts) {
    if (bp.battle.status === "COMPLETED") {
      if (!bp.battle.winnerId) draws += 1;
      else if (bp.battle.winnerId === userId) wins += 1;
      else losses += 1;
    }
  }

  return {
    academic: {
      registrationNumber: studentMaster.registrationNumber,
      fullName: studentMaster.fullName,
      department: studentMaster.department,
      academicYear: studentMaster.academicYear || "2026-2027",
      year: studentMaster.year,
      semester: studentMaster.semester,
      section: studentMaster.section || "-",
      group: studentMaster.group,
      institutionalEmail: officialEmail,
      mobileNumber: isStaffViewer ? studentMaster.mobileNumber || null : null,
      accountStatus: user?.status || "ACTIVE",
      assignedSubjects: allocations.map((a) => ({
        subjectCode: a.subjectCode,
        subjectName: a.subjectName,
        facultyName: a.faculty ? formatFacultyName(a.faculty.title, a.faculty.fullName) : "Not Assigned",
        section: a.section || studentMaster.section || "-",
        group: a.group,
      })),
    },
    laboratories: labRecords.map((r) => ({
      id: r.id,
      subjectCode: r.subjectCode,
      subjectName: r.subjectName,
      assignedExperiments: r.totalPrograms,
      completedExperiments: r.completedPrograms,
      pendingExperiments: r.pendingPrograms,
      completionPct: r.completionPct,
      pdfStatus: r.pdfStatus,
      eligibleForPdf: evaluateLabRecordEligibility(r.completedPrograms, r.totalPrograms).eligible,
    })),
    attendance: {
      recordedSessions: attendanceRows.length,
      presentSessions: attPresent,
      attendancePct: attendanceRows.length > 0 ? Math.round((attPresent / attendanceRows.length) * 100) : null,
    },
    coding: {
      totalSubmissions: submissions.length,
      acceptedSubmissions: acceptedSubs.length,
      rejectedSubmissions: Math.max(0, submissions.length - acceptedSubs.length),
      acceptanceRate: submissions.length > 0 ? Math.round((acceptedSubs.length / submissions.length) * 100) : 0,
      uniqueSolvedProblems: solvedCount,
      preferredLanguage,
      languagesUsed,
      languageBreakdown: Array.from(langTotalCounts.entries()).map(([language, total]) => ({
        language,
        total,
        accepted: langAcceptedCounts.get(language) || 0,
      })),
      currentStreak: user?.codingStreaks?.[0]?.currentStreak ?? 0,
      longestStreak: user?.codingStreaks?.[0]?.longestStreak ?? 0,
    },
    leetcode: {
      linked: Boolean(cp?.leetcodeUsername),
      username: cp?.leetcodeUsername || null,
      profileUrl: cp?.leetcodeProfileUrl || null,
      easySolved: cp?.easySolved ?? 0,
      mediumSolved: cp?.mediumSolved ?? 0,
      hardSolved: cp?.hardSolved ?? 0,
      totalSolved: cp?.totalSolved ?? 0,
      contestRating: cp?.contestRating ?? null,
      lastSyncedAt: cp?.lastSyncedAt || null,
      lastSyncStatus: cp?.lastSyncStatus || "UNLINKED",
      snapshots: (cp?.syncHistory || []).map((h: any) => ({
        syncedAt: h.syncedAt,
        totalSolved: h.totalSolved,
        codingPoints: h.codingPoints,
        status: h.status,
      })),
    },
    competitions: {
      contestsParticipated: contestRegs,
      battlesParticipated: battleParts.length,
      wins,
      losses,
      draws,
      communityContributions: forumTopics,
    },
    timeline: submissions.slice(0, 20).map((s) => ({
      id: s.id,
      type: "SUBMISSION",
      title: s.question?.title || s.problem?.title || "Coding Submission",
      status: s.status,
      language: s.language,
      marks: s.obtainedMarks ?? s.score ?? null,
      timestamp: s.submittedAt,
    })),
  };
}

export async function previewAndSendFacultyReminder(
  actorUserId: string,
  payload: {
    targetType: "INDIVIDUAL" | "PENDING_EXPERIMENTS" | "INCOMPLETE_RECORDS" | "GROUP" | "PENDING_FEEDBACK";
    registrationNumber?: string;
    subjectCode?: string;
    group?: string;
    title: string;
    message: string;
    dryRun?: boolean;
  }
) {
  const analytics = await getFacultyAnalyticsOverview(actorUserId, {
    subjectCode: payload.subjectCode,
    group: payload.group,
  });

  let targets = analytics.students;
  if (payload.targetType === "INDIVIDUAL" && payload.registrationNumber) {
    const reg = payload.registrationNumber.trim().toUpperCase();
    targets = targets.filter((s) => s.registrationNumber.toUpperCase() === reg);
  } else if (payload.targetType === "PENDING_EXPERIMENTS") {
    targets = targets.filter((s) => s.pendingExperiments > 0);
  } else if (payload.targetType === "INCOMPLETE_RECORDS") {
    targets = targets.filter((s) => !s.eligibleForPdf);
  } else if (payload.targetType === "PENDING_FEEDBACK") {
    // Scope to assigned students with active user accounts
    targets = targets.filter((s) => Boolean(s.userId));
  }

  const recipients = targets
    .filter((t) => Boolean(t.userId))
    .map((t) => ({
      userId: t.userId as string,
      registrationNumber: t.registrationNumber,
      studentName: t.studentName,
    }));

  if (payload.dryRun) {
    return { recipientCount: recipients.length, recipients };
  }
  if (recipients.length === 0) {
    throw new ApiError("No eligible activated student recipients found for this reminder", 400);
  }

  const title = (payload.title || "Academic Lab Reminder").trim().slice(0, 120);
  const message = (payload.message || "").trim().slice(0, 1000);
  if (!message) throw new ApiError("Reminder message is required", 400);

  // Prevent duplicate reminder spam within 12 hours
  const twelveHoursAgo = new Date(Date.now() - 12 * 60 * 60 * 1000);
  const recent = await prisma.notification.findMany({
    where: {
      userId: { in: recipients.map((r) => r.userId) },
      title,
      createdAt: { gte: twelveHoursAgo },
    },
    select: { userId: true },
  });
  const recentlyNotified = new Set(recent.map((r) => r.userId));
  const freshRecipients = recipients.filter((r) => !recentlyNotified.has(r.userId));

  if (freshRecipients.length > 0) {
    await prisma.notification.createMany({
      data: freshRecipients.map((r) => ({
        userId: r.userId,
        type: "INFO",
        title,
        content: message,
        link: "/student/labs",
      })),
    });
  }

  await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: "FACULTY_REMINDER_SENT",
      resource: "Notification",
      details: {
        targetType: payload.targetType,
        title,
        sentCount: freshRecipients.length,
        skippedDuplicates: recipients.length - freshRecipients.length,
      },
    },
  });

  return {
    sentCount: freshRecipients.length,
    skippedDuplicates: recipients.length - freshRecipients.length,
    recipients: freshRecipients,
  };
}

export interface HodAcademicIntelligenceFilters {
  academicYear?: string;
  year?: number;
  semester?: number;
  subjectCode?: string;
  facultyId?: string;
  section?: string;
  group?: string;
}

export async function getHodAcademicIntelligence(filters: HodAcademicIntelligenceFilters = {}) {
  const key = `hod:academic-intel:${filters.academicYear || "ALL"}:${filters.year || "ALL"}:${filters.semester || "ALL"}:${filters.subjectCode || "ALL"}:${filters.facultyId || "ALL"}:${filters.section || "ALL"}:${filters.group || "ALL"}`;
  return cacheAside(key, 30, () => _getHodAcademicIntelligence(filters));
}

async function _getHodAcademicIntelligence(filters: HodAcademicIntelligenceFilters) {
  const allocWhere: any = { isActive: true };
  if (filters.academicYear) allocWhere.academicYear = filters.academicYear;
  if (filters.year) allocWhere.year = filters.year;
  if (filters.semester) allocWhere.semester = filters.semester;
  if (filters.subjectCode) allocWhere.subjectCode = filters.subjectCode.toUpperCase();
  if (filters.facultyId) allocWhere.facultyId = filters.facultyId;
  if (filters.section) allocWhere.section = filters.section.toUpperCase();
  if (filters.group) allocWhere.group = filters.group.toUpperCase();

  const [
    totalUniqueStudents,
    activeFacultyCount,
    registeredFacultyCount,
    totalAllocations,
    allocs,
    subjects,
    records,
    pendingViolationReviews,
    attendanceCounts,
    feedbackCount,
    contestRegCount,
    battlePartCount,
    internalEntries,
    yearSemGroups,
    activeFacultyOptions,
    allSubmissions,
    userAttendanceRows,
  ] = await Promise.all([
    prisma.studentMaster.count({ where: { isActive: true } }),
    prisma.facultyMaster.count({ where: { isActive: true } }),
    prisma.user.count({ where: { role: "FACULTY", deletedAt: null } }),
    prisma.labAllocation.count({ where: { isActive: true } }),
    prisma.labAllocation.findMany({
      where: allocWhere,
      include: {
        faculty: true,
        student: { select: { id: true, registrationNumber: true, fullName: true, section: true, group: true, year: true, semester: true, dobConfigured: true } },
      },
    }),
    prisma.subject.findMany({ where: { isLab: true }, select: { id: true, code: true, name: true } }),
    prisma.laboratoryRecord.findMany({
      select: {
        labAllocationId: true,
        subjectCode: true,
        completedPrograms: true,
        totalPrograms: true,
        pendingPrograms: true,
        completionPct: true,
        pdfStatus: true,
        approvalStatus: true,
      },
    }),
    prisma.violation.count({ where: { reviewStatus: "PENDING" } }),
    prisma.attendance.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.feedbackResponse.count(),
    prisma.contestRegistration.count(),
    prisma.battleParticipant.count(),
    prisma.internalMarkEntry.findMany({
      select: { registrationNumber: true, criteria1: true, criteria2: true, criteria3: true, subjectCode: true },
    }),
    prisma.studentMaster.groupBy({
      by: ["year", "semester"],
      where: { isActive: true },
      _count: { _all: true },
      orderBy: [{ year: "asc" }, { semester: "asc" }],
    }),
    prisma.facultyMaster.findMany({
      where: { isActive: true },
      select: { id: true, employeeId: true, title: true, fullName: true, email: true },
      orderBy: { employeeId: "asc" },
    }),
    prisma.submission.findMany({
      select: {
        id: true,
        userId: true,
        questionId: true,
        problemId: true,
        status: true,
        obtainedMarks: true,
        facultyAwardedMarks: true,
        facultyReviewStatus: true,
        submittedAt: true,
        user: { select: { registrationNumber: true } },
        question: { select: { subject: { select: { code: true } } } },
        labSchedule: { select: { subject: { select: { code: true } } } },
        labAllocation: { select: { subjectCode: true } },
      },
    }),
    prisma.attendance.findMany({
      select: { studentId: true, status: true },
    }),
  ]);

  // Canonical unique solved problems across BOTH Question (ML/CNS labs) and Problem (practice)
  const uniqueAcceptedPairs = new Set<string>();
  const uniqueAttemptedPairs = new Set<string>();
  const pendingSubmissionReviews = allSubmissions.filter(
    (s) => (s.facultyReviewStatus || "PENDING_REVIEW") === "PENDING_REVIEW"
  ).length;
  const approvedSubmissionCount = allSubmissions.filter(
    (s) => s.facultyReviewStatus === "APPROVED"
  ).length;
  const rejectedSubmissionCount = allSubmissions.filter(
    (s) => s.facultyReviewStatus === "REJECTED"
  ).length;

  // Map submissions by `${regNo}:${subjectCode}` for exact subject/section/group rollups
  const subsByRegSubj = new Map<string, typeof allSubmissions>();
  for (const s of allSubmissions) {
    const targetId = s.questionId || s.problemId || s.id;
    uniqueAttemptedPairs.add(`${s.userId}:${targetId}`);
    if (s.status === "ACCEPTED") {
      uniqueAcceptedPairs.add(`${s.userId}:${targetId}`);
    }
    const reg = (s.user?.registrationNumber || "").toUpperCase();
    const sc = (
      s.labAllocation?.subjectCode ||
      s.labSchedule?.subject?.code ||
      s.question?.subject?.code ||
      ""
    ).toUpperCase();
    if (reg && sc) {
      const k = `${reg}:${sc}`;
      const list = subsByRegSubj.get(k) || [];
      list.push(s);
      subsByRegSubj.set(k, list);
    }
  }
  const solvedCount = uniqueAcceptedPairs.size;
  const assignedFacultyCount = new Set(allocs.map((a) => a.facultyId)).size;
  const totalFaculty = assignedFacultyCount || activeFacultyCount;

  // Attendance per userId
  const attByUser = new Map<string, { present: number; total: number }>();
  for (const a of userAttendanceRows) {
    const cur = attByUser.get(a.studentId) || { present: 0, total: 0 };
    cur.total += 1;
    if (a.status === "PRESENT" || a.status === "LATE" || a.status === "EXCUSED") cur.present += 1;
    attByUser.set(a.studentId, cur);
  }
  // Internal marks per `${regNo}:${subjectCode}`
  const internalByRegSubj = new Map<string, number>();
  for (const im of internalEntries) {
    if (im.criteria1 == null && im.criteria2 == null && im.criteria3 == null) continue;
    const total = Number(im.criteria1 ?? 0) + Number(im.criteria2 ?? 0) + Number(im.criteria3 ?? 0);
    internalByRegSubj.set(`${(im.registrationNumber || "").toUpperCase()}:${(im.subjectCode || "").toUpperCase()}`, total);
  }

  const subjectByCode = new Map(subjects.map((s) => [s.code.toUpperCase(), s]));
  const rawQuestions = await prisma.question.findMany({
    where: {
      subjectId: { in: subjects.map((s) => s.id) },
      isPublished: true,
      isApproved: true,
    },
    select: { id: true, title: true, slug: true, subjectId: true, marks: true, maxMarks: true },
  });
  const legQuestions = rawQuestions.filter((q) => isLegitimateLabExperiment(q));
  const expCountBySubj = new Map<string, number>();
  for (const q of legQuestions) {
    const subj = subjects.find((s) => s.id === q.subjectId);
    if (subj) {
      const code = subj.code.toUpperCase();
      expCountBySubj.set(code, (expCountBySubj.get(code) || 0) + 1);
    }
  }

  const recordByAlloc = new Map(records.map((r) => [r.labAllocationId, r]));
  const regNos = Array.from(new Set(allocs.map((a) => a.student.registrationNumber)));
  const users = regNos.length
    ? await prisma.user.findMany({
        where: { registrationNumber: { in: regNos }, deletedAt: null },
        select: {
          id: true,
          registrationNumber: true,
          studentProfile: { select: { codingProfile: { select: { leetcodeUsername: true, totalSolved: true } } } },
        },
      })
    : [];
  const userByReg = new Map(users.map((u) => [u.registrationNumber!, u]));

  // Group by Faculty + Subject + Section + Group (detailed) AND deduplicated by Faculty ID
  const facultyRowsMap = new Map<string, any>();
  const facultyUniqueMap = new Map<string, any>();
  const subjectAgg = new Map<string, { subjectCode: string; subjectName: string; studentIds: Set<string>; allocations: number; completedPctSum: number; eligible: number; approved: number; totalExperiments: number; attemptedExps: number; acceptedExps: number; pendingReviews: number; approvedExps: number; rejectedExps: number; marksSum: number; marksCount: number; attPresent: number; attTotal: number; facultyNames: Set<string>; sections: Set<string>; groups: Set<string> }>();
  const sectionAgg = new Map<string, { section: string; studentIds: Set<string>; allocations: number; assignedExps: number; attemptedExps: number; acceptedExps: number; approvedExps: number; pendingReviews: number; marksSum: number; marksCount: number; attPresent: number; attTotal: number; internalSum: number; internalCount: number; completedPctSum: number }>();
  const groupAgg = new Map<string, { group: string; studentIds: Set<string>; allocations: number; assignedExps: number; attemptedExps: number; acceptedExps: number; approvedExps: number; pendingReviews: number; marksSum: number; marksCount: number; attPresent: number; attTotal: number; internalSum: number; internalCount: number; completedPctSum: number }>();

  let totalAssignedExp = 0;
  let totalCompletedExp = 0;
  let totalApprovedRecords = 0;
  let totalPendingApprovals = 0;

  for (const a of allocs) {
    const fKey = `${a.facultyId}:${a.subjectCode}:${a.section || "-"}:${a.group}`;
    const rec = recordByAlloc.get(a.id);
    const u = userByReg.get(a.student.registrationNumber);
    const published = expCountBySubj.get(a.subjectCode.toUpperCase()) || 0;
    const comp = rec?.completedPrograms ?? 0;
    const tot = rec?.totalPrograms && rec.totalPrograms > 0 ? rec.totalPrograms : published;
    const pct = tot > 0 ? Math.min(100, Math.round((comp / tot) * 100)) : 0;
    const elig = evaluateLabRecordEligibility(comp, tot, rec?.approvalStatus).eligible;
    const isApproved = rec?.approvalStatus === "APPROVED";

    totalAssignedExp += tot;
    totalCompletedExp += comp;
    if (isApproved) totalApprovedRecords += 1;
    else if (tot > 0 && comp >= tot) totalPendingApprovals += 1;

    const fName = a.faculty ? formatFacultyName(a.faculty.title, a.faculty.fullName) : "Unassigned";
    const row = facultyRowsMap.get(fKey) || {
      facultyId: a.facultyId,
      facultyName: fName,
      employeeId: a.faculty?.employeeId || "-",
      subjectCode: a.subjectCode,
      subjectName: a.subjectName,
      section: a.section || "-",
      group: a.group,
      assignedStudents: 0,
      publishedExperiments: published,
      completedAssignments: 0,
      pendingAssignments: 0,
      studentsCompletedAll: 0,
      studentsWithPending: 0,
      pctSum: 0,
      recordEligibleCount: 0,
      pendingApprovalsCount: 0,
      linkedLeetCodeCount: 0,
    };

    row.assignedStudents += 1;
    row.completedAssignments += comp;
    row.pendingAssignments += Math.max(0, tot - comp);
    if (tot > 0 && comp >= tot) row.studentsCompletedAll += 1;
    else if (tot > 0) row.studentsWithPending += 1;
    row.pctSum += pct;
    if (elig) row.recordEligibleCount += 1;
    if (rec?.approvalStatus === "PENDING" && tot > 0 && comp >= tot) row.pendingApprovalsCount += 1;
    if (u?.studentProfile?.codingProfile?.leetcodeUsername) row.linkedLeetCodeCount += 1;
    facultyRowsMap.set(fKey, row);

    const fu = facultyUniqueMap.get(a.facultyId) || {
      facultyId: a.facultyId,
      employeeId: a.faculty?.employeeId || "-",
      facultyName: fName,
      email: a.faculty?.email || "",
      subjects: new Set<string>(),
      sectionsSet: new Set<string>(),
      groupsSet: new Set<string>(),
      studentIds: new Set<string>(),
      totalAssignedAssignments: 0,
      completedAssignments: 0,
      pendingAssignments: 0,
      pendingApprovals: 0,
      approvedRecords: 0,
      pctSum: 0,
      rowCount: 0,
    };
    fu.subjects.add(a.subjectCode);
    if (a.section) fu.sectionsSet.add(a.section);
    if (a.group) fu.groupsSet.add(a.group);
    fu.studentIds.add(a.studentId);
    fu.totalAssignedAssignments += tot;
    fu.completedAssignments += comp;
    fu.pendingAssignments += Math.max(0, tot - comp);
    if (isApproved) fu.approvedRecords += 1;
    else if (tot > 0 && comp >= tot) fu.pendingApprovals += 1;
    fu.pctSum += pct;
    fu.rowCount += 1;
    facultyUniqueMap.set(a.facultyId, fu);

    const regUpper = (a.student.registrationNumber || "").toUpperCase();
    const scUpper = a.subjectCode.toUpperCase();
    const allocSubs = subsByRegSubj.get(`${regUpper}:${scUpper}`) || [];
    const allocAttemptedSet = new Set(allocSubs.map((s) => s.questionId || s.problemId || s.id));
    const allocAcceptedSet = new Set(allocSubs.filter((s) => s.status === "ACCEPTED").map((s) => s.questionId || s.problemId || s.id));
    const allocApprovedSet = new Set(allocSubs.filter((s) => s.facultyReviewStatus === "APPROVED").map((s) => s.questionId || s.problemId || s.id));
    const allocRejectedSet = new Set(allocSubs.filter((s) => s.facultyReviewStatus === "REJECTED").map((s) => s.questionId || s.problemId || s.id));
    const allocPendingRev = allocSubs.filter((s) => (s.facultyReviewStatus || "PENDING_REVIEW") === "PENDING_REVIEW").length;
    const allocMarksVals = allocSubs
      .filter((s) => s.facultyAwardedMarks != null || s.status === "ACCEPTED")
      .map((s) => Number(s.facultyAwardedMarks ?? s.obtainedMarks ?? 0));
    const uAtt = u ? attByUser.get(u.id) : undefined;
    const uInt = internalByRegSubj.get(`${regUpper}:${scUpper}`);

    const sEntry = subjectAgg.get(a.subjectCode) || {
      subjectCode: a.subjectCode,
      subjectName: a.subjectName || subjectByCode.get(scUpper)?.name || a.subjectCode,
      studentIds: new Set<string>(),
      allocations: 0,
      completedPctSum: 0,
      eligible: 0,
      approved: 0,
      totalExperiments: published,
      attemptedExps: 0,
      acceptedExps: 0,
      pendingReviews: 0,
      approvedExps: 0,
      rejectedExps: 0,
      marksSum: 0,
      marksCount: 0,
      attPresent: 0,
      attTotal: 0,
      facultyNames: new Set<string>(),
      sections: new Set<string>(),
      groups: new Set<string>(),
    };
    sEntry.studentIds.add(a.studentId);
    sEntry.allocations += 1;
    sEntry.completedPctSum += pct;
    sEntry.attemptedExps += allocAttemptedSet.size;
    sEntry.acceptedExps += allocAcceptedSet.size;
    sEntry.pendingReviews += allocPendingRev;
    sEntry.approvedExps += allocApprovedSet.size;
    sEntry.rejectedExps += allocRejectedSet.size;
    for (const mv of allocMarksVals) { sEntry.marksSum += mv; sEntry.marksCount += 1; }
    if (uAtt) { sEntry.attPresent += uAtt.present; sEntry.attTotal += uAtt.total; }
    if (elig) sEntry.eligible += 1;
    if (isApproved) sEntry.approved += 1;
    sEntry.facultyNames.add(fName);
    if (a.section) sEntry.sections.add(a.section);
    if (a.group) sEntry.groups.add(a.group);
    subjectAgg.set(a.subjectCode, sEntry);

    const secKey = a.section || "-";
    const secEntry = sectionAgg.get(secKey) || {
      section: secKey,
      studentIds: new Set<string>(),
      allocations: 0,
      assignedExps: 0,
      attemptedExps: 0,
      acceptedExps: 0,
      approvedExps: 0,
      pendingReviews: 0,
      marksSum: 0,
      marksCount: 0,
      attPresent: 0,
      attTotal: 0,
      internalSum: 0,
      internalCount: 0,
      completedPctSum: 0,
    };
    secEntry.studentIds.add(a.studentId);
    secEntry.allocations += 1;
    secEntry.assignedExps += tot;
    secEntry.attemptedExps += allocAttemptedSet.size;
    secEntry.acceptedExps += allocAcceptedSet.size;
    secEntry.approvedExps += allocApprovedSet.size;
    secEntry.pendingReviews += allocPendingRev;
    for (const mv of allocMarksVals) { secEntry.marksSum += mv; secEntry.marksCount += 1; }
    if (uAtt) { secEntry.attPresent += uAtt.present; secEntry.attTotal += uAtt.total; }
    if (uInt !== undefined) { secEntry.internalSum += uInt; secEntry.internalCount += 1; }
    secEntry.completedPctSum += pct;
    sectionAgg.set(secKey, secEntry);

    const gEntry = groupAgg.get(a.group) || {
      group: a.group,
      studentIds: new Set<string>(),
      allocations: 0,
      assignedExps: 0,
      attemptedExps: 0,
      acceptedExps: 0,
      approvedExps: 0,
      pendingReviews: 0,
      marksSum: 0,
      marksCount: 0,
      attPresent: 0,
      attTotal: 0,
      internalSum: 0,
      internalCount: 0,
      completedPctSum: 0,
    };
    gEntry.studentIds.add(a.studentId);
    gEntry.allocations += 1;
    gEntry.assignedExps += tot;
    gEntry.attemptedExps += allocAttemptedSet.size;
    gEntry.acceptedExps += allocAcceptedSet.size;
    gEntry.approvedExps += allocApprovedSet.size;
    gEntry.pendingReviews += allocPendingRev;
    for (const mv of allocMarksVals) { gEntry.marksSum += mv; gEntry.marksCount += 1; }
    if (uAtt) { gEntry.attPresent += uAtt.present; gEntry.attTotal += uAtt.total; }
    if (uInt !== undefined) { gEntry.internalSum += uInt; gEntry.internalCount += 1; }
    gEntry.completedPctSum += pct;
    groupAgg.set(a.group, gEntry);
  }

  const facultyPerformance = Array.from(facultyRowsMap.values()).map((r) => ({
    ...r,
    avgCompletionPct: r.assignedStudents > 0 ? Math.round(r.pctSum / r.assignedStudents) : 0,
  }));

  // Ensure every active official faculty appears even when 0 students are allocated
  for (const fm of activeFacultyOptions) {
    if (!facultyUniqueMap.has(fm.id)) {
      facultyUniqueMap.set(fm.id, {
        facultyId: fm.id,
        employeeId: fm.employeeId,
        facultyName: formatFacultyName(fm.title, fm.fullName),
        email: fm.email || "",
        subjects: new Set<string>(),
        sectionsSet: new Set<string>(),
        groupsSet: new Set<string>(),
        studentIds: new Set<string>(),
        totalAssignedAssignments: 0,
        completedAssignments: 0,
        pendingAssignments: 0,
        pendingApprovals: 0,
        approvedRecords: 0,
        pctSum: 0,
        rowCount: 0,
      });
    }
  }

  const facultySummaries = Array.from(facultyUniqueMap.values())
    .map((f) => ({
      facultyId: f.facultyId,
      employeeId: f.employeeId,
      facultyName: f.facultyName,
      email: f.email,
      subjects: Array.from(f.subjects).sort(),
      assignedSections: Array.from(f.sectionsSet).sort(),
      assignedGroups: Array.from(f.groupsSet).sort(),
      totalStudents: f.studentIds.size,
      totalAssignedExperiments: f.totalAssignedAssignments,
      completedAssignments: f.completedAssignments,
      pendingAssignments: f.pendingAssignments,
      pendingApprovals: f.pendingApprovals,
      approvedRecords: f.approvedRecords,
      avgCompletionPct: f.rowCount > 0 ? Math.round(f.pctSum / f.rowCount) : 0,
      sections: facultyPerformance.filter((r) => r.facultyId === f.facultyId),
    }))
    .sort((a, b) => a.employeeId.localeCompare(b.employeeId));

  // Attendance percentage
  let totalAtt = 0;
  let presentAtt = 0;
  for (const ac of attendanceCounts) {
    totalAtt += ac._count._all;
    if (ac.status === "PRESENT" || ac.status === "LATE" || ac.status === "EXCUSED") {
      presentAtt += ac._count._all;
    }
  }
  const attendancePct = totalAtt > 0 ? Math.round((presentAtt / totalAtt) * 1000) / 10 : 0;

  // Average internal marks (distinguish not entered vs actual 0)
  const enteredMarks = internalEntries.filter(
    (e) => e.criteria1 != null || e.criteria2 != null || e.criteria3 != null
  );
  const avgInternalMarks =
    enteredMarks.length > 0
      ? Math.round(
          (enteredMarks.reduce(
            (sum, e) => sum + (e.criteria1 ?? 0) + (e.criteria2 ?? 0) + (e.criteria3 ?? 0),
            0
          ) /
            enteredMarks.length) *
            10
        ) / 10
      : null;

  const feedbackPct =
    totalUniqueStudents > 0 ? Math.min(100, Math.round((feedbackCount / totalUniqueStudents) * 1000) / 10) : 0;

  // Weekly submission trend (last 7 days)
  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const weekSubs = await prisma.submission.findMany({
    where: { submittedAt: { gte: sevenDaysAgo } },
    select: { submittedAt: true, status: true },
  });
  const weekMap = new Map<string, { date: string; total: number; accepted: number }>();
  for (const s of weekSubs) {
    const d = s.submittedAt.toISOString().slice(0, 10);
    const cur = weekMap.get(d) || { date: d, total: 0, accepted: 0 };
    cur.total += 1;
    if (s.status === "ACCEPTED") cur.accepted += 1;
    weekMap.set(d, cur);
  }

  return {
    overview: {
      totalStudents: totalUniqueStudents,
      activeStudents: totalUniqueStudents,
      totalFaculty,
      assignedFacultyCount,
      activeFacultyCount,
      registeredFacultyCount,
      totalAllocations,
      activeLaboratories: subjects.length,
      assignedExperiments: totalAssignedExp,
      completedExperiments: totalCompletedExp,
      approvedRecords: totalApprovedRecords,
      pendingApprovals: pendingSubmissionReviews,
      pendingRecordApprovals: totalPendingApprovals,
      approvedSubmissions: approvedSubmissionCount,
      rejectedSubmissions: rejectedSubmissionCount,
      totalSubmissionAttempts: allSubmissions.length,
      uniqueAttemptedProblems: uniqueAttemptedPairs.size,
      pendingViolationReviews,
      attendancePct,
      feedbackCount,
      feedbackPct,
      avgInternalMarks,
      uniqueProblemsSolved: solvedCount,
      contestParticipation: contestRegCount,
      battleParticipation: battlePartCount,
    },
    totals: {
      deduplicatedStudents: totalUniqueStudents,
      totalAllocations,
      filteredUniqueStudents: regNos.length,
      filteredAllocations: allocs.length,
      publishedExperiments: legQuestions.length,
      readyPdfs: records.filter((r) => r.pdfStatus === "READY").length,
      failedPdfs: records.filter((r) => r.pdfStatus === "FAILED").length,
    },
    yearSemesterBreakdown: yearSemGroups.map((g) => ({
      year: g.year,
      semester: g.semester,
      label: `${g.year}-${g.semester}`,
      studentCount: g._count._all,
    })),
    facultySummaries,
    facultyPerformance,
    filterOptions: {
      academicYears: ["2026-2027", "2025-2026"],
      subjects: subjects.map((s) => ({ code: s.code, name: s.name })),
      faculty: activeFacultyOptions.map((f) => ({
        id: f.id,
        employeeId: f.employeeId,
        name: formatFacultyName(f.title, f.fullName),
      })),
      sections: ["A1", "A2", "A3", "A4", "A5", "A6"],
      groups: ["A", "B"],
    },
    charts: {
      subjectCompletion: Array.from(subjectAgg.values()).map((s) => ({
        label: s.subjectCode,
        subjectName: s.subjectName,
        uniqueStudents: s.studentIds.size,
        allocations: s.allocations,
        avgCompletionPct: s.totalExperiments > 0 && s.allocations > 0 ? Math.round(s.completedPctSum / s.allocations) : null,
        eligibleCount: s.eligible,
        approvedCount: s.approved,
        totalExperiments: s.totalExperiments,
        attemptedExperiments: s.attemptedExps,
        acceptedExperiments: s.acceptedExps,
        pendingReviews: s.pendingReviews,
        approvedExperiments: s.approvedExps,
        rejectedExperiments: s.rejectedExps,
        completedExperiments: s.acceptedExps,
        averageMarks: s.marksCount > 0 ? Number((s.marksSum / s.marksCount).toFixed(1)) : null,
        attendancePct: s.attTotal > 0 ? Math.round((s.attPresent / s.attTotal) * 100) : null,
        facultyNames: Array.from(s.facultyNames).sort(),
        sections: Array.from(s.sections).sort(),
        groups: Array.from(s.groups).sort(),
      })),
      sectionPerformance: Array.from(sectionAgg.values())
        .map((s) => ({
          label: s.section,
          studentCount: s.studentIds.size,
          allocations: s.allocations,
          assignedExperiments: s.assignedExps,
          attemptedExperiments: s.attemptedExps,
          acceptedExperiments: s.acceptedExps,
          approvedExperiments: s.approvedExps,
          pendingApprovals: s.pendingReviews,
          averageMarks: s.marksCount > 0 ? Number((s.marksSum / s.marksCount).toFixed(1)) : null,
          avgCompletionPct: s.assignedExps > 0 ? Math.round((s.acceptedExps / s.assignedExps) * 100) : null,
          attendancePct: s.attTotal > 0 ? Math.round((s.attPresent / s.attTotal) * 100) : null,
          avgInternalMarks: s.internalCount > 0 ? Number((s.internalSum / s.internalCount).toFixed(1)) : null,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      groupPerformance: Array.from(groupAgg.values())
        .map((g) => ({
          label: g.group,
          studentCount: g.studentIds.size,
          allocations: g.allocations,
          assignedExperiments: g.assignedExps,
          attemptedExperiments: g.attemptedExps,
          acceptedExperiments: g.acceptedExps,
          approvedExperiments: g.approvedExps,
          pendingApprovals: g.pendingReviews,
          averageMarks: g.marksCount > 0 ? Number((g.marksSum / g.marksCount).toFixed(1)) : null,
          avgCompletionPct: g.assignedExps > 0 ? Math.round((g.acceptedExps / g.assignedExps) * 100) : null,
          attendancePct: g.attTotal > 0 ? Math.round((g.attPresent / g.attTotal) * 100) : null,
          avgInternalMarks: g.internalCount > 0 ? Number((g.internalSum / g.internalCount).toFixed(1)) : null,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
      weeklySubmissions: Array.from(weekMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    },
  };
}

export async function getDataIntegrityReport() {
  const [
    studentsWithoutAllocs,
    failedPdfRecords,
    unsyncedLeetCode,
    unauthorizedQuestions,
    allAllocs,
  ] = await Promise.all([
    prisma.studentMaster.findMany({
      where: { isActive: true, allocations: { none: { isActive: true } } },
      select: { id: true, registrationNumber: true, fullName: true, section: true, group: true },
      take: 50,
    }),
    prisma.laboratoryRecord.findMany({
      where: { pdfStatus: "FAILED" },
      select: { id: true, subjectCode: true, lastError: true, studentMasterId: true },
    }),
    prisma.codingProfile.findMany({
      where: {
        leetcodeUsername: { not: null },
        OR: [{ lastSyncedAt: null }, { lastSyncStatus: { not: "SUCCESS" } }],
      },
      select: { id: true, leetcodeUsername: true, lastSyncStatus: true, lastSyncError: true },
    }),
    prisma.question.findMany({
      where: {
        isPublished: true,
        OR: [
          { title: { equals: "Two Sum", mode: "insensitive" } },
          { slug: "two-sum" },
          { slug: { startsWith: "practice-" } },
          { slug: { startsWith: "demo-" } },
        ],
      },
      select: { id: true, title: true, slug: true, subjectId: true },
    }),
    prisma.labAllocation.findMany({
      where: { isActive: true },
      select: { id: true, studentId: true, subjectCode: true },
    }),
  ]);

  const seenAlloc = new Set<string>();
  const duplicateAllocIds: string[] = [];
  for (const a of allAllocs) {
    const k = `${a.studentId}:${a.subjectCode}`;
    if (seenAlloc.has(k)) duplicateAllocIds.push(a.id);
    else seenAlloc.add(k);
  }

  return {
    checks: {
      studentsMissingAllocations: studentsWithoutAllocs.length,
      duplicateAllocations: duplicateAllocIds.length,
      failedPdfJobs: failedPdfRecords.length,
      unsyncedLeetCodeAccounts: unsyncedLeetCode.length,
      unauthorizedDefaultQuestions: unauthorizedQuestions.length,
    },
    details: {
      studentsWithoutAllocs,
      failedPdfRecords,
      unsyncedLeetCode,
      unauthorizedQuestions,
      duplicateAllocIds: duplicateAllocIds.slice(0, 50),
    },
  };
}

export async function runSafeDataRepair(
  actorUserId: string,
  action: "RETRY_FAILED_PDFS" | "UNPUBLISH_UNAUTHORIZED_DEFAULTS" | "SYNC_UNSYNCED_LEETCODE"
) {
  let affected = 0;
  if (action === "RETRY_FAILED_PDFS") {
    const failed = await prisma.laboratoryRecord.findMany({
      where: { pdfStatus: "FAILED" },
      select: { id: true, completedPrograms: true, totalPrograms: true },
    });
    for (const r of failed) {
      if (evaluateLabRecordEligibility(r.completedPrograms, r.totalPrograms).eligible) {
        enqueueLabRecordPdfGeneration(r.id);
        affected += 1;
      }
    }
  } else if (action === "UNPUBLISH_UNAUTHORIZED_DEFAULTS") {
    const res = await prisma.question.updateMany({
      where: {
        isPublished: true,
        OR: [
          { title: { equals: "Two Sum", mode: "insensitive" } },
          { slug: "two-sum" },
          { slug: { startsWith: "practice-" } },
          { slug: { startsWith: "demo-" } },
        ],
      },
      data: { isPublished: false },
    });
    affected = res.count;
  } else if (action === "SYNC_UNSYNCED_LEETCODE") {
    const rows = await prisma.codingProfile.findMany({
      where: {
        leetcodeUsername: { not: null },
        OR: [{ lastSyncedAt: null }, { lastSyncStatus: { not: "SUCCESS" } }],
      },
      select: { id: true },
      take: 25,
    });
    for (const row of rows) {
      await syncSingleCodingProfile(row.id).catch(() => undefined);
      affected += 1;
    }
  }

  await invalidateCachePrefix("hod:").catch(() => {});
  await invalidateCachePrefix("leaderboard:").catch(() => {});

  await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: `DATA_REPAIR_${action}`,
      resource: "AcademicIntelligence",
      details: { affected },
    },
  });

  return { action, affected };
}

export function normalizeSubmissionLanguage(raw?: string | null): string {
  const s = String(raw || "").trim().toUpperCase();
  if (s === "C++" || s === "CPP") return "CPP";
  if (s === "PYTHON3" || s === "PYTHON") return "PYTHON";
  if (s === "PYTHON_ML" || s === "PYTHONML") return "PYTHON_ML";
  if (s === "JS" || s === "JAVASCRIPT") return "JAVASCRIPT";
  if (s === "JAVA" || s === "C") return s;
  return s || "OTHER";
}

export interface LanguageAnalyticsFilters {
  language?: string;
  year?: number;
  semester?: number;
  section?: string;
  group?: string;
  activityType?: string; // ALL | PRACTICE | LAB | CONTEST | BATTLE
  startDate?: string;
  endDate?: string;
}

export async function getHodLanguageAnalytics(filters: LanguageAnalyticsFilters = {}) {
  const subs = await prisma.submission.findMany({
    where: {
      ...(filters.startDate || filters.endDate
        ? {
            submittedAt: {
              ...(filters.startDate ? { gte: new Date(`${filters.startDate}T00:00:00+05:30`) } : {}),
              ...(filters.endDate ? { lte: new Date(`${filters.endDate}T23:59:59+05:30`) } : {}),
            },
          }
        : {}),
    },
    select: {
      id: true,
      userId: true,
      language: true,
      status: true,
      problemId: true,
      questionId: true,
      labScheduleId: true,
      contestId: true,
      submittedAt: true,
      user: {
        select: {
          id: true,
          fullName: true,
          registrationNumber: true,
          year: true,
          semester: true,
          section: true,
          studentProfile: { select: { batch: true } },
        },
      },
    },
    orderBy: { submittedAt: "desc" },
    take: 15000,
  });

  const filteredSubs = subs.filter((s) => {
    const u = s.user;
    if (!u?.registrationNumber) return false;
    if (filters.year && u.year !== Number(filters.year)) return false;
    if (filters.semester && u.semester !== Number(filters.semester)) return false;
    if (filters.section && String(u.section || "").toUpperCase() !== filters.section.trim().toUpperCase()) return false;
    if (filters.group) {
      const g = String(u.studentProfile?.batch || "").replace(/^(group|batch)\s*/i, "").trim().toUpperCase();
      if (g !== filters.group.trim().toUpperCase()) return false;
    }
    const act = String(filters.activityType || "ALL").toUpperCase();
    if (act === "LAB" && !s.labScheduleId) return false;
    if (act === "CONTEST" && !s.contestId) return false;
    if (act === "PRACTICE" && (s.labScheduleId || s.contestId)) return false;
    return true;
  });

  const langs = ["C", "CPP", "JAVA", "PYTHON", "PYTHON_ML", "JAVASCRIPT"];
  const langStatsMap = new Map<
    string,
    {
      language: string;
      studentIds: Set<string>;
      totalSubmissions: number;
      acceptedSubmissions: number;
      solvedKeys: Set<string>;
      contestSubmissions: number;
    }
  >();
  for (const l of langs) {
    langStatsMap.set(l, {
      language: l,
      studentIds: new Set(),
      totalSubmissions: 0,
      acceptedSubmissions: 0,
      solvedKeys: new Set(),
      contestSubmissions: 0,
    });
  }

  const studentLangMap = new Map<
    string,
    {
      registrationNumber: string;
      fullName: string;
      year: number | null;
      semester: number | null;
      section: string | null;
      languages: Set<string>;
      acceptedByLang: Map<string, number>;
      totalByLang: Map<string, number>;
    }
  >();

  for (const s of filteredSubs) {
    const lang = normalizeSubmissionLanguage(s.language);
    if (!langStatsMap.has(lang)) {
      langStatsMap.set(lang, {
        language: lang,
        studentIds: new Set(),
        totalSubmissions: 0,
        acceptedSubmissions: 0,
        solvedKeys: new Set(),
        contestSubmissions: 0,
      });
    }
    const st = langStatsMap.get(lang)!;
    st.studentIds.add(s.userId);
    st.totalSubmissions += 1;
    if (s.contestId) st.contestSubmissions += 1;
    if (s.status === "ACCEPTED") {
      st.acceptedSubmissions += 1;
      const pKey = s.questionId || s.problemId;
      if (pKey) st.solvedKeys.add(`${s.userId}:${pKey}`);
    }

    if (!studentLangMap.has(s.userId)) {
      studentLangMap.set(s.userId, {
        registrationNumber: s.user.registrationNumber!,
        fullName: s.user.fullName,
        year: s.user.year ?? null,
        semester: s.user.semester ?? null,
        section: s.user.section ?? null,
        languages: new Set(),
        acceptedByLang: new Map(),
        totalByLang: new Map(),
      });
    }
    const stu = studentLangMap.get(s.userId)!;
    stu.languages.add(lang);
    stu.totalByLang.set(lang, (stu.totalByLang.get(lang) || 0) + 1);
    if (s.status === "ACCEPTED") {
      stu.acceptedByLang.set(lang, (stu.acceptedByLang.get(lang) || 0) + 1);
    }
  }

  const targetLang = filters.language && filters.language.toUpperCase() !== "ALL"
    ? normalizeSubmissionLanguage(filters.language)
    : null;

  const students = Array.from(studentLangMap.values())
    .filter((stu) => !targetLang || stu.languages.has(targetLang))
    .map((stu) => {
      // Preferred language rule: highest accepted submissions, tie-breaker highest total submissions
      const preferred =
        Array.from(stu.acceptedByLang.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
        Array.from(stu.totalByLang.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ||
        null;
      const totalSubs = Array.from(stu.totalByLang.values()).reduce((a, b) => a + b, 0);
      const acceptedSubs = Array.from(stu.acceptedByLang.values()).reduce((a, b) => a + b, 0);
      return {
        registrationNumber: stu.registrationNumber,
        fullName: stu.fullName,
        institutionalEmail: `${stu.registrationNumber.toLowerCase()}@rgmcet.edu.in`,
        year: stu.year,
        semester: stu.semester,
        section: stu.section,
        languagesUsed: Array.from(stu.languages),
        preferredLanguage: preferred,
        totalSubmissions: targetLang ? stu.totalByLang.get(targetLang) || 0 : totalSubs,
        acceptedSubmissions: targetLang ? stu.acceptedByLang.get(targetLang) || 0 : acceptedSubs,
      };
    })
    .sort((a, b) => b.acceptedSubmissions - a.acceptedSubmissions || a.registrationNumber.localeCompare(b.registrationNumber));

  const languages = Array.from(langStatsMap.values()).map((st) => ({
    language: st.language,
    uniqueStudents: st.studentIds.size,
    totalSubmissions: st.totalSubmissions,
    acceptedSubmissions: st.acceptedSubmissions,
    uniqueProblemsSolved: st.solvedKeys.size,
    acceptanceRate: st.totalSubmissions > 0 ? Math.round((st.acceptedSubmissions / st.totalSubmissions) * 100) : 0,
    contestSubmissions: st.contestSubmissions,
  }));

  const multiLanguageStudents = Array.from(studentLangMap.values()).filter((s) => s.languages.size > 1).length;

  return {
    preferredRule: "Determined by highest accepted submissions (tie-breaker: highest total submissions).",
    multiLanguageStudents,
    totalActiveStudents: studentLangMap.size,
    languages,
    students: students.slice(0, 200),
  };
}

export async function exportLanguageAnalyticsCsv(filters: LanguageAnalyticsFilters = {}) {
  const data = await getHodLanguageAnalytics(filters);
  const header = [
    "Registration Number",
    "Student Name",
    "Institutional Email",
    "Year",
    "Semester",
    "Section",
    "Preferred Language",
    "Languages Used",
    "Total Submissions",
    "Accepted Submissions",
  ].join(",");
  const rows = data.students.map((s) =>
    [
      s.registrationNumber,
      `"${s.fullName.replace(/"/g, '""')}"`,
      s.institutionalEmail,
      s.year ?? "",
      s.semester ?? "",
      s.section ?? "",
      s.preferredLanguage ?? "",
      `"${s.languagesUsed.join("; ")}"`,
      s.totalSubmissions,
      s.acceptedSubmissions,
    ].join(",")
  );
  return {
    filename: `rgmcse-language-analytics-${filters.language || "all"}.csv`,
    contentType: "text/csv; charset=utf-8",
    buffer: Buffer.from([header, ...rows].join("\n"), "utf8"),
  };
}

export async function getHodFacultyWorkload() {
  const allocations = await prisma.labAllocation.findMany({
    where: { isActive: true },
    include: {
      faculty: { select: { id: true, fullName: true, title: true, employeeId: true } },
    },
  });
  const pendingLabApprovalsTotal = await prisma.laboratoryRecord.count({
    where: { approvalStatus: "PENDING" },
  });
  const facultyMap = new Map<
    string,
    {
      facultyId: string;
      employeeId: string | null;
      facultyName: string;
      subjects: Set<string>;
      sections: Set<string>;
      assignedStudents: Set<string>;
    }
  >();
  for (const a of allocations) {
    if (!a.faculty) continue;
    if (!facultyMap.has(a.facultyId)) {
      facultyMap.set(a.facultyId, {
        facultyId: a.facultyId,
        employeeId: a.faculty.employeeId || null,
        facultyName: formatFacultyName(a.faculty.title, a.faculty.fullName),
        subjects: new Set(),
        sections: new Set(),
        assignedStudents: new Set(),
      });
    }
    const entry = facultyMap.get(a.facultyId)!;
    entry.subjects.add(a.subjectCode);
    if (a.section) entry.sections.add(`${a.section}${a.group ? `-${a.group}` : ""}`);
    entry.assignedStudents.add(a.studentId);
  }
  return {
    pendingLabApprovalsTotal,
    faculty: Array.from(facultyMap.values()).map((f) => ({
      facultyId: f.facultyId,
      employeeId: f.employeeId,
      facultyName: f.facultyName,
      subjectCount: f.subjects.size,
      subjects: Array.from(f.subjects),
      sectionGroups: Array.from(f.sections),
      assignedStudentCount: f.assignedStudents.size,
    })),
  };
}

export async function getHodExperimentMatrix(filters: {
  subjectCode?: string;
  section?: string;
  group?: string;
  facultyId?: string;
  page?: number;
  limit?: number;
}) {
  const page = Math.max(1, Number(filters.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(filters.limit) || 25));
  const allocWhere: any = { isActive: true };
  if (filters.subjectCode) allocWhere.subjectCode = filters.subjectCode.toUpperCase();
  if (filters.section) allocWhere.section = filters.section.toUpperCase();
  if (filters.group) allocWhere.group = filters.group.toUpperCase();
  if (filters.facultyId) allocWhere.facultyId = filters.facultyId;

  const [total, allocs, subjects] = await Promise.all([
    prisma.labAllocation.count({ where: allocWhere }),
    prisma.labAllocation.findMany({
      where: allocWhere,
      include: {
        student: { select: { id: true, registrationNumber: true, fullName: true } },
        faculty: { select: { id: true, title: true, fullName: true } },
      },
      orderBy: [{ student: { registrationNumber: "asc" } }],
      skip: (page - 1) * limit,
      take: limit,
    }),
    prisma.subject.findMany({
      where: filters.subjectCode ? { code: filters.subjectCode.toUpperCase() } : { isLab: true },
      select: { id: true, code: true, name: true },
    }),
  ]);

  const rawQuestions = await prisma.question.findMany({
    where: {
      subjectId: { in: subjects.map((s) => s.id) },
      isPublished: true,
      isApproved: true,
    },
    select: { id: true, title: true, slug: true, subjectId: true, maxMarks: true, marks: true },
    orderBy: { createdAt: "asc" },
  });
  const experiments = rawQuestions.filter((q) => isLegitimateLabExperiment(q));

  const regNos = allocs.map((a) => a.student.registrationNumber);
  const users = regNos.length
    ? await prisma.user.findMany({
        where: { registrationNumber: { in: regNos }, deletedAt: null },
        select: { id: true, registrationNumber: true },
      })
    : [];
  const userIdByReg = new Map(users.map((u) => [u.registrationNumber!, u.id]));
  const userIds = users.map((u) => u.id);

  const [submissions, records] = await Promise.all([
    userIds.length && experiments.length
      ? prisma.submission.findMany({
          where: { userId: { in: userIds } },
          select: {
            id: true,
            userId: true,
            problemId: true,
            questionId: true,
            status: true,
            score: true,
            submittedAt: true,
          },
          orderBy: { submittedAt: "desc" },
        })
      : Promise.resolve([]),
    allocs.length
      ? prisma.laboratoryRecord.findMany({
          where: { labAllocationId: { in: allocs.map((a) => a.id) } },
          select: { labAllocationId: true, approvalStatus: true, correctionNotes: true },
        })
      : Promise.resolve([]),
  ]);

  const recordByAlloc = new Map(records.map((r) => [r.labAllocationId, r]));
  const latestSubByUserProb = new Map<string, (typeof submissions)[number]>();
  for (const s of submissions) {
    const pid = s.questionId || s.problemId;
    if (!pid) continue;
    const k = `${s.userId}:${pid}`;
    if (!latestSubByUserProb.has(k)) latestSubByUserProb.set(k, s);
  }

  const rows = allocs.map((a) => {
    const uid = userIdByReg.get(a.student.registrationNumber);
    const rec = recordByAlloc.get(a.id);
    const recApproved = rec?.approvalStatus === "APPROVED";
    const recCorrections = rec?.approvalStatus === "CORRECTIONS_REQUESTED";
    let completed = 0;
    const cells = experiments.map((exp) => {
      const sub = uid ? latestSubByUserProb.get(`${uid}:${exp.id}`) : undefined;
      let cellStatus:
        | "NOT_ATTEMPTED"
        | "IN_PROGRESS"
        | "SUBMITTED"
        | "EVALUATED"
        | "CORRECTION_REQUIRED"
        | "FACULTY_APPROVED" = "NOT_ATTEMPTED";
      if (sub) {
        if (recApproved && sub.status === "ACCEPTED") {
          cellStatus = "FACULTY_APPROVED";
          completed += 1;
        } else if (recCorrections && sub.status !== "ACCEPTED") {
          cellStatus = "CORRECTION_REQUIRED";
        } else if (sub.score > 0) {
          cellStatus = "EVALUATED";
          if (sub.status === "ACCEPTED") completed += 1;
        } else if (sub.status === "ACCEPTED") {
          cellStatus = "SUBMITTED";
          completed += 1;
        } else {
          cellStatus = "IN_PROGRESS";
        }
      }
      return {
        experimentId: exp.id,
        status: cellStatus,
        submissionId: sub?.id || null,
        marksAwarded: sub ? sub.score : null,
        maxMarks: exp.maxMarks ?? exp.marks ?? 10,
        facultyRemarks: rec?.correctionNotes || null,
        submittedAt: sub?.submittedAt || null,
      };
    });
    return {
      allocationId: a.id,
      registrationNumber: a.student.registrationNumber,
      studentName: a.student.fullName,
      subjectCode: a.subjectCode,
      section: a.section || "-",
      group: a.group,
      facultyName: a.faculty ? formatFacultyName(a.faculty.title, a.faculty.fullName) : "Unassigned",
      completionPct: experiments.length > 0 ? Math.round((completed / experiments.length) * 100) : 0,
      cells,
    };
  });

  const experimentTotals = experiments.map((exp, idx) => {
    const done = rows.filter((r) =>
      ["SUBMITTED", "EVALUATED", "FACULTY_APPROVED"].includes(r.cells[idx]?.status)
    ).length;
    return {
      experimentId: exp.id,
      title: exp.title,
      maxMarks: exp.maxMarks ?? exp.marks ?? 10,
      completionPct: rows.length > 0 ? Math.round((done / rows.length) * 100) : 0,
    };
  });

  return {
    experiments: experimentTotals,
    rows,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  };
}

const ALERT_ACTIONS_KEY = "academic_support_alert_actions";

export async function getHodAcademicSupportAlerts(filters: {
  completionThreshold?: number;
  subjectCode?: string;
  section?: string;
}) {
  const completionThreshold = Math.min(100, Math.max(0, Number(filters.completionThreshold ?? 50)));
  const allocWhere: any = { isActive: true };
  if (filters.subjectCode) allocWhere.subjectCode = filters.subjectCode.toUpperCase();
  if (filters.section) allocWhere.section = filters.section.toUpperCase();

  const [allocs, records, actionsSetting, violations] = await Promise.all([
    prisma.labAllocation.findMany({
      where: allocWhere,
      include: {
        student: { select: { id: true, registrationNumber: true, fullName: true, dobConfigured: true } },
        faculty: { select: { id: true, title: true, fullName: true } },
      },
    }),
    prisma.laboratoryRecord.findMany({
      select: { labAllocationId: true, completedPrograms: true, totalPrograms: true, approvalStatus: true },
    }),
    prisma.platformSettings.findUnique({ where: { key: ALERT_ACTIONS_KEY } }),
    prisma.violation.groupBy({
      by: ["studentId"],
      where: { reviewStatus: "PENDING" },
      _count: { _all: true },
    }),
  ]);

  const recordByAlloc = new Map(records.map((r) => [r.labAllocationId, r]));
  const actionMap = (actionsSetting?.value && typeof actionsSetting.value === "object"
    ? (actionsSetting.value as Record<string, any>)
    : {});

  const alerts: Array<{
    id: string;
    type: string;
    severity: "HIGH" | "MEDIUM" | "LOW";
    registrationNumber: string;
    studentName: string;
    subjectCode: string;
    section: string;
    facultyName: string;
    reason: string;
    suggestedAction: string;
    status: string;
    updatedBy?: string;
    note?: string;
    updatedAt?: string;
  }> = [];

  for (const a of allocs) {
    const rec = recordByAlloc.get(a.id);
    const fName = a.faculty ? formatFacultyName(a.faculty.title, a.faculty.fullName) : "Unassigned";
    const sec = a.section || "-";

    if (!a.student.dobConfigured) {
      const id = `creds:${a.student.registrationNumber}`;
      const act = actionMap[id];
      alerts.push({
        id,
        type: "CREDENTIALS_PENDING",
        severity: "MEDIUM",
        registrationNumber: a.student.registrationNumber,
        studentName: a.student.fullName,
        subjectCode: a.subjectCode,
        section: sec,
        facultyName: fName,
        reason: "DOB login credential is not yet configured.",
        suggestedAction: "Configure DOB via HOD Credential Import or Add Student.",
        status: act?.status || "OPEN",
        updatedBy: act?.updatedBy,
        note: act?.note,
        updatedAt: act?.updatedAt,
      });
    }

    if (rec && rec.totalPrograms > 0) {
      const pct = Math.round((rec.completedPrograms / rec.totalPrograms) * 100);
      if (pct < completionThreshold) {
        const id = `lowcomp:${a.id}`;
        const act = actionMap[id];
        alerts.push({
          id,
          type: "LOW_COMPLETION",
          severity: pct === 0 ? "HIGH" : "MEDIUM",
          registrationNumber: a.student.registrationNumber,
          studentName: a.student.fullName,
          subjectCode: a.subjectCode,
          section: sec,
          facultyName: fName,
          reason: `Completion ${rec.completedPrograms}/${rec.totalPrograms} (${pct}%) is below ${completionThreshold}% threshold.`,
          suggestedAction: "Schedule faculty check-in during next lab session.",
          status: act?.status || "OPEN",
          updatedBy: act?.updatedBy,
          note: act?.note,
          updatedAt: act?.updatedAt,
        });
      }
      if (rec.completedPrograms >= rec.totalPrograms && rec.approvalStatus === "PENDING") {
        const id = `approval:${a.id}`;
        const act = actionMap[id];
        alerts.push({
          id,
          type: "PENDING_APPROVAL",
          severity: "LOW",
          registrationNumber: a.student.registrationNumber,
          studentName: a.student.fullName,
          subjectCode: a.subjectCode,
          section: sec,
          facultyName: fName,
          reason: `All ${rec.totalPrograms} experiments completed; awaiting faculty approval.`,
          suggestedAction: "Follow up with assigned faculty to review record.",
          status: act?.status || "OPEN",
          updatedBy: act?.updatedBy,
          note: act?.note,
          updatedAt: act?.updatedAt,
        });
      }
    }
  }

  return {
    thresholds: { completionThreshold },
    pendingViolationStudents: violations.length,
    summary: {
      total: alerts.length,
      open: alerts.filter((a) => a.status === "OPEN").length,
      acknowledged: alerts.filter((a) => a.status === "ACKNOWLEDGED").length,
      followUp: alerts.filter((a) => a.status === "FOLLOW_UP").length,
      resolved: alerts.filter((a) => a.status === "RESOLVED").length,
    },
    alerts,
  };
}

export async function updateAcademicSupportAlertAction(
  actorId: string,
  payload: { alertId: string; action: "ACKNOWLEDGE" | "FOLLOW_UP" | "RESOLVE"; note?: string }
) {
  if (!payload.alertId) throw new ApiError("alertId is required", 400);
  const statusMap = {
    ACKNOWLEDGE: "ACKNOWLEDGED",
    FOLLOW_UP: "FOLLOW_UP",
    RESOLVE: "RESOLVED",
  } as const;
  const nextStatus = statusMap[payload.action];
  if (!nextStatus) throw new ApiError("Invalid alert action", 400);

  const actor = await prisma.user.findUnique({ where: { id: actorId }, select: { email: true, fullName: true } });
  const existing = await prisma.platformSettings.findUnique({ where: { key: ALERT_ACTIONS_KEY } });
  const map = existing?.value && typeof existing.value === "object"
    ? { ...(existing.value as Record<string, any>) }
    : {};
  const entry = {
    status: nextStatus,
    note: payload.note?.trim() || null,
    updatedBy: actor?.fullName || actor?.email || actorId,
    updatedAt: new Date().toISOString(),
  };
  map[payload.alertId] = entry;

  await prisma.$transaction([
    prisma.platformSettings.upsert({
      where: { key: ALERT_ACTIONS_KEY },
      create: { key: ALERT_ACTIONS_KEY, value: map as any, updatedBy: actorId },
      update: { value: map as any, updatedBy: actorId },
    }),
    prisma.auditLog.create({
      data: {
        actorId,
        action: `SUPPORT_ALERT_${payload.action}`,
        resource: "AcademicSupportAlert",
        resourceId: payload.alertId,
        details: entry as any,
      },
    }),
  ]);

  return { alertId: payload.alertId, ...entry };
}

export async function exportHodAcademicIntelligence(
  format: "csv" | "xlsx" | "pdf",
  filters: HodAcademicIntelligenceFilters = {}
): Promise<{ filename: string; contentType: string; buffer: Buffer }> {
  const data = await getHodAcademicIntelligence(filters);
  const stamp = new Date().toISOString().slice(0, 10);
  const rows = data.facultySummaries.map((f) => ({
    employeeId: f.employeeId,
    facultyName: f.facultyName,
    subjects: f.subjects.join(", "),
    sections: f.assignedSections.join(", "),
    totalStudents: f.totalStudents,
    assignedExperiments: f.totalAssignedExperiments,
    completedAssignments: f.completedAssignments,
    pendingApprovals: f.pendingApprovals,
    avgCompletionPct: f.avgCompletionPct,
  }));

  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Academic Intelligence");
    ws.columns = [
      { header: "Faculty ID", key: "employeeId", width: 14 },
      { header: "Faculty Name", key: "facultyName", width: 28 },
      { header: "Subjects", key: "subjects", width: 16 },
      { header: "Sections", key: "sections", width: 18 },
      { header: "Assigned Students", key: "totalStudents", width: 18 },
      { header: "Assigned Exp", key: "assignedExperiments", width: 14 },
      { header: "Completed", key: "completedAssignments", width: 12 },
      { header: "Pending Approvals", key: "pendingApprovals", width: 18 },
      { header: "Completion %", key: "avgCompletionPct", width: 14 },
    ];
    ws.addRows(rows);
    const out = await wb.xlsx.writeBuffer();
    return {
      filename: `RGMCSE_Academic_Intelligence_${stamp}.xlsx`,
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: Buffer.from(out),
    };
  }

  if (format === "pdf") {
    const buf = await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ margin: 36, size: "A4", layout: "landscape" });
      const chunks: Buffer[] = [];
      doc.on("data", (c) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);

      doc.fontSize(16).fillColor("#2D493B").text("RGMCET — Department of CSE", { align: "center" });
      doc.fontSize(12).fillColor("#18221D").text("HOD Academic Intelligence Consolidated Report", { align: "center" });
      doc.fontSize(9).fillColor("#68736C").text(`Generated: ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`, { align: "center" });
      doc.moveDown(1);

      doc.fontSize(10).fillColor("#2D493B").text(
        `Students: ${data.overview.totalStudents} | Faculty: ${data.overview.totalFaculty} | Labs: ${data.overview.activeLaboratories} | Pending Approvals: ${data.overview.pendingApprovals} | Pending Violations: ${data.overview.pendingViolationReviews} | Attendance: ${data.overview.attendancePct}%`
      );
      doc.moveDown(0.8);

      for (const r of rows) {
        doc.fontSize(9).fillColor("#18221D").text(
          `${r.employeeId} | ${r.facultyName} | Subjects: ${r.subjects || "-"} | Sections: ${r.sections || "-"} | Students: ${r.totalStudents} | Completion: ${r.avgCompletionPct}% | Pending Approvals: ${r.pendingApprovals}`
        );
      }
      doc.end();
    });
    return {
      filename: `RGMCSE_Academic_Intelligence_${stamp}.pdf`,
      contentType: "application/pdf",
      buffer: buf,
    };
  }

  const header = "Faculty ID,Faculty Name,Subjects,Sections,Assigned Students,Assigned Exp,Completed,Pending Approvals,Completion %";
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csvLines = rows.map((r) =>
    [r.employeeId, r.facultyName, r.subjects, r.sections, r.totalStudents, r.assignedExperiments, r.completedAssignments, r.pendingApprovals, r.avgCompletionPct]
      .map(esc)
      .join(",")
  );
  return {
    filename: `RGMCSE_Academic_Intelligence_${stamp}.csv`,
    contentType: "text/csv; charset=utf-8",
    buffer: Buffer.from([header, ...csvLines].join("\n"), "utf8"),
  };
}
