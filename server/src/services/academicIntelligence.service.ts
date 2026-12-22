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

async function resolveFacultyMaster(userId: string, overrideFacultyId?: string) {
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
  const [submissions, solvedCount, attendanceRows, labRecords, battleParts, contestRegs, forumTopics] =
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
      user?.studentProfile?.id
        ? prisma.solvedProblem.count({ where: { studentId: user.studentProfile.id } })
        : Promise.resolve(0),
      userId
        ? prisma.attendance.findMany({
            where: { studentId: userId },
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

  const cp = user?.studentProfile?.codingProfile;
  const languagesUsed = Array.from(new Set(submissions.map((s) => s.language)));
  const acceptedSubs = submissions.filter((s) => s.status === "ACCEPTED");
  const attPresent = attendanceRows.filter((a) => a.status === "PRESENT" || a.status === "LATE").length;

  let wins = 0;
  let losses = 0;
  for (const bp of battleParts) {
    if (bp.battle.status === "COMPLETED") {
      if (bp.battle.winnerId === userId) wins += 1;
      else losses += 1;
    }
  }

  return {
    academic: {
      registrationNumber: studentMaster.registrationNumber,
      fullName: studentMaster.fullName,
      department: studentMaster.department,
      year: studentMaster.year,
      semester: studentMaster.semester,
      section: studentMaster.section || "-",
      group: studentMaster.group,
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
      uniqueSolvedProblems: solvedCount,
      languagesUsed,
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

export async function getHodAcademicIntelligence(filters: { subjectCode?: string; section?: string; group?: string } = {}) {
  const key = `hod:academic-intel:${filters.subjectCode || "ALL"}:${filters.section || "ALL"}:${filters.group || "ALL"}`;
  return cacheAside(key, 30, () => _getHodAcademicIntelligence(filters));
}

async function _getHodAcademicIntelligence(filters: { subjectCode?: string; section?: string; group?: string }) {
  const allocWhere: any = { isActive: true };
  if (filters.subjectCode) allocWhere.subjectCode = filters.subjectCode.toUpperCase();
  if (filters.section) allocWhere.section = filters.section;
  if (filters.group) allocWhere.group = filters.group;

  const [totalUniqueStudents, totalAllocations, allocs, subjects, records] = await Promise.all([
    prisma.studentMaster.count({ where: { isActive: true } }),
    prisma.labAllocation.count({ where: { isActive: true } }),
    prisma.labAllocation.findMany({
      where: allocWhere,
      include: {
        faculty: true,
        student: { select: { id: true, registrationNumber: true, fullName: true, section: true, group: true } },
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
      },
    }),
  ]);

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

  // Group by Faculty + Subject + Section + Group
  const facultyRowsMap = new Map<string, any>();
  const subjectAgg = new Map<string, { subjectCode: string; allocations: number; completedPctSum: number; eligible: number }>();
  const sectionAgg = new Map<string, { section: string; allocations: number; completedPctSum: number }>();
  const groupAgg = new Map<string, { group: string; allocations: number; completedPctSum: number }>();

  for (const a of allocs) {
    const fKey = `${a.facultyId}:${a.subjectCode}:${a.section || "-"}:${a.group}`;
    const rec = recordByAlloc.get(a.id);
    const u = userByReg.get(a.student.registrationNumber);
    const published = expCountBySubj.get(a.subjectCode.toUpperCase()) || 0;
    const comp = rec?.completedPrograms ?? 0;
    const tot = rec?.totalPrograms && rec.totalPrograms > 0 ? rec.totalPrograms : published;
    const pct = tot > 0 ? Math.min(100, Math.round((comp / tot) * 100)) : 0;
    const elig = evaluateLabRecordEligibility(comp, tot).eligible;

    const row = facultyRowsMap.get(fKey) || {
      facultyId: a.facultyId,
      facultyName: a.faculty ? formatFacultyName(a.faculty.title, a.faculty.fullName) : "Unassigned",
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
      linkedLeetCodeCount: 0,
    };

    row.assignedStudents += 1;
    row.completedAssignments += comp;
    row.pendingAssignments += Math.max(0, tot - comp);
    if (tot > 0 && comp >= tot) row.studentsCompletedAll += 1;
    else if (tot > 0) row.studentsWithPending += 1;
    row.pctSum += pct;
    if (elig) row.recordEligibleCount += 1;
    if (u?.studentProfile?.codingProfile?.leetcodeUsername) row.linkedLeetCodeCount += 1;
    facultyRowsMap.set(fKey, row);

    const sEntry = subjectAgg.get(a.subjectCode) || { subjectCode: a.subjectCode, allocations: 0, completedPctSum: 0, eligible: 0 };
    sEntry.allocations += 1;
    sEntry.completedPctSum += pct;
    if (elig) sEntry.eligible += 1;
    subjectAgg.set(a.subjectCode, sEntry);

    const secKey = a.section || "-";
    const secEntry = sectionAgg.get(secKey) || { section: secKey, allocations: 0, completedPctSum: 0 };
    secEntry.allocations += 1;
    secEntry.completedPctSum += pct;
    sectionAgg.set(secKey, secEntry);

    const gEntry = groupAgg.get(a.group) || { group: a.group, allocations: 0, completedPctSum: 0 };
    gEntry.allocations += 1;
    gEntry.completedPctSum += pct;
    groupAgg.set(a.group, gEntry);
  }

  const facultyPerformance = Array.from(facultyRowsMap.values()).map((r) => ({
    ...r,
    avgCompletionPct: r.assignedStudents > 0 ? Math.round(r.pctSum / r.assignedStudents) : 0,
  }));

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
    totals: {
      deduplicatedStudents: totalUniqueStudents,
      totalAllocations,
      filteredUniqueStudents: regNos.length,
      filteredAllocations: allocs.length,
      publishedExperiments: legQuestions.length,
      readyPdfs: records.filter((r) => r.pdfStatus === "READY").length,
      failedPdfs: records.filter((r) => r.pdfStatus === "FAILED").length,
    },
    facultyPerformance,
    charts: {
      subjectCompletion: Array.from(subjectAgg.values()).map((s) => ({
        label: s.subjectCode,
        avgCompletionPct: s.allocations > 0 ? Math.round(s.completedPctSum / s.allocations) : 0,
        allocations: s.allocations,
        eligibleCount: s.eligible,
      })),
      sectionPerformance: Array.from(sectionAgg.values()).map((s) => ({
        label: s.section,
        avgCompletionPct: s.allocations > 0 ? Math.round(s.completedPctSum / s.allocations) : 0,
        allocations: s.allocations,
      })),
      groupPerformance: Array.from(groupAgg.values()).map((g) => ({
        label: g.group,
        avgCompletionPct: g.allocations > 0 ? Math.round(g.completedPctSum / g.allocations) : 0,
        allocations: g.allocations,
      })),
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
