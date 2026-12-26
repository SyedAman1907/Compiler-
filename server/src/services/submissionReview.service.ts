import ExcelJS from "exceljs";
import { LabRecordEntryApprovalStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { invalidateCachePrefix } from "../lib/cache";
import { triggerPlacementRecalc } from "./placementSync.service";
import { getIo } from "./submission.service";

export type FacultyReviewStatus = "PENDING_REVIEW" | "APPROVED" | "REJECTED";

function formatIst(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const dt = typeof d === "string" ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " IST";
}

function normalizeSubjectCode(sub: {
  labAllocation?: { subjectCode: string | null } | null;
  labSchedule?: { subject?: { code: string | null } | null } | null;
  question?: { subject?: { code: string | null } | null } | null;
}): string {
  const raw =
    sub.labAllocation?.subjectCode ||
    sub.labSchedule?.subject?.code ||
    sub.question?.subject?.code ||
    "";
  return raw.trim().toUpperCase();
}

function resolveFacultyOrFilters(actor: {
  email?: string | null;
  registrationNumber?: string | null;
  facultyProfile?: { employeeId?: string | null } | null;
}) {
  const or: any[] = [];
  if (actor.email) {
    or.push({ email: { equals: actor.email, mode: "insensitive" } });
    const prefix = actor.email.split("@")[0];
    if (prefix) or.push({ email: { startsWith: `${prefix}@`, mode: "insensitive" } });
  }
  if (actor.facultyProfile?.employeeId) {
    or.push({ employeeId: { equals: actor.facultyProfile.employeeId, mode: "insensitive" } });
  }
  if (actor.registrationNumber) {
    or.push({ employeeId: { equals: actor.registrationNumber, mode: "insensitive" } });
  }
  return or;
}

async function resolveActorFacultyMasters(actorId: string) {
  const actor = await prisma.user.findUnique({
    where: { id: actorId },
    select: {
      id: true,
      fullName: true,
      email: true,
      role: true,
      registrationNumber: true,
      facultyProfile: { select: { employeeId: true } },
    },
  });
  if (!actor) throw new ApiError("User not found", 404);
  const facultyOr = resolveFacultyOrFilters(actor);
  const fms = facultyOr.length
    ? await prisma.facultyMaster.findMany({
        where: { OR: facultyOr },
        select: { id: true, fullName: true, email: true, employeeId: true },
      })
    : [];
  return { actor, facultyIds: fms.map((f) => f.id) };
}

export interface SubmissionReviewListParams {
  actorId: string;
  actorRole: string;
  page?: number;
  limit?: number;
  search?: string;
  academicYear?: string;
  year?: string;
  semester?: string;
  subjectCode?: string;
  section?: string;
  group?: string;
  experimentId?: string;
  language?: string;
  status?: string; // compiler verdict
  facultyReviewStatus?: string;
  view?: "submissions" | "students" | "experiments";
}

export async function listSubmissionsForReview(params: SubmissionReviewListParams) {
  const isHod = params.actorRole === "ADMIN" || params.actorRole === "SUPER_ADMIN";
  if (!isHod && params.actorRole !== "FACULTY") {
    throw new ApiError("Unauthorized", 403);
  }

  const safePage = Math.max(1, Number(params.page) || 1);
  const safeLimit = Math.max(1, Math.min(100, Number(params.limit) || 25));

  // Resolve actor's active subject-specific allocations (no cross-subject bleed!)
  let facultyIds: string[] = [];
  let assignedAllocKeys = new Set<string>(); // `${REG_NO}:${SUBJECT_CODE}`
  let assignedRegSet = new Set<string>();
  let assignedSubjectSet = new Set<string>();

  if (!isHod) {
    const resolved = await resolveActorFacultyMasters(params.actorId);
    facultyIds = resolved.facultyIds;
    if (facultyIds.length === 0) {
      return emptyListPayload(safePage, safeLimit);
    }
    const myAllocs = await prisma.labAllocation.findMany({
      where: { facultyId: { in: facultyIds }, isActive: true },
      select: {
        subjectCode: true,
        student: { select: { registrationNumber: true } },
      },
    });
    if (myAllocs.length === 0) {
      return emptyListPayload(safePage, safeLimit);
    }
    for (const a of myAllocs) {
      const reg = (a.student?.registrationNumber || "").toUpperCase();
      const subj = (a.subjectCode || "").toUpperCase();
      if (!reg) continue;
      assignedRegSet.add(reg);
      if (subj) {
        assignedSubjectSet.add(subj);
        assignedAllocKeys.add(`${reg}:${subj}`);
      }
    }
  }

  const where: any = {};
  if (!isHod) {
    where.user = { registrationNumber: { in: Array.from(assignedRegSet) } };
  }
  if (params.language && params.language !== "ALL") {
    where.language = params.language.toUpperCase();
  }
  if (params.status && params.status !== "ALL") {
    where.status = params.status.toUpperCase();
  }
  if (params.facultyReviewStatus && params.facultyReviewStatus !== "ALL") {
    where.facultyReviewStatus = params.facultyReviewStatus.toUpperCase();
  }
  if (params.experimentId && params.experimentId !== "ALL") {
    where.OR = [
      { questionId: params.experimentId },
      { problemId: params.experimentId },
    ];
  }
  if (params.search?.trim()) {
    const q = params.search.trim();
    const searchOr = [
      { user: { registrationNumber: { contains: q, mode: "insensitive" } } },
      { user: { fullName: { contains: q, mode: "insensitive" } } },
      { question: { title: { contains: q, mode: "insensitive" } } },
      { problem: { title: { contains: q, mode: "insensitive" } } },
    ];
    if (where.OR) {
      where.AND = [{ OR: where.OR }, { OR: searchOr }];
      delete where.OR;
    } else {
      where.OR = searchOr;
    }
  }

  // Fetch up to 1000 recent matching submissions (single indexed query, no N+1)
  const rawSubs = await prisma.submission.findMany({
    where,
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          registrationNumber: true,
          email: true,
          year: true,
          semester: true,
          section: true,
        },
      },
      problem: { select: { id: true, title: true, slug: true, marks: true } },
      question: {
        select: {
          id: true,
          title: true,
          slug: true,
          marks: true,
          maxMarks: true,
          subject: { select: { id: true, code: true, name: true } },
          labQuestions: { select: { orderIndex: true, marks: true }, take: 1, orderBy: { orderIndex: "asc" } },
        },
      },
      labSchedule: {
        select: {
          id: true,
          title: true,
          subject: { select: { id: true, code: true, name: true } },
        },
      },
      labAllocation: {
        select: {
          id: true,
          subjectCode: true,
          subjectName: true,
          section: true,
          group: true,
          academicYear: true,
          year: true,
          semester: true,
          facultyId: true,
        },
      },
      reviewAudits: {
        orderBy: { createdAt: "desc" },
        take: 1,
        select: { action: true, actorName: true, reason: true, createdAt: true },
      },
    },
    orderBy: { submittedAt: "desc" },
    take: 1000,
  });

  // Batch fetch subject-specific LabAllocations and reviewer names (zero N+1!)
  const regNos = Array.from(
    new Set(rawSubs.map((s) => (s.user?.registrationNumber || "").toUpperCase()).filter(Boolean))
  );
  const reviewerIds = Array.from(
    new Set(rawSubs.map((s) => s.facultyReviewedBy).filter((x): x is string => Boolean(x)))
  );

  const [allocRows, reviewerRows] = await Promise.all([
    regNos.length
      ? prisma.labAllocation.findMany({
          where: { isActive: true, student: { registrationNumber: { in: regNos } } },
          select: {
            id: true,
            subjectCode: true,
            subjectName: true,
            section: true,
            group: true,
            academicYear: true,
            year: true,
            semester: true,
            facultyId: true,
            student: { select: { registrationNumber: true } },
            faculty: { select: { id: true, fullName: true } },
          },
        })
      : Promise.resolve([]),
    reviewerIds.length
      ? prisma.user.findMany({
          where: { id: { in: reviewerIds } },
          select: { id: true, fullName: true },
        })
      : Promise.resolve([]),
  ]);

  const allocByRegSubj = new Map<string, (typeof allocRows)[0]>();
  const firstAllocByReg = new Map<string, (typeof allocRows)[0]>();
  for (const a of allocRows) {
    const r = (a.student?.registrationNumber || "").toUpperCase();
    const sc = (a.subjectCode || "").toUpperCase();
    if (!r) continue;
    if (sc) allocByRegSubj.set(`${r}:${sc}`, a);
    if (!firstAllocByReg.has(r)) firstAllocByReg.set(r, a);
  }
  const reviewerNameById = new Map(reviewerRows.map((u) => [u.id, u.fullName]));

  // Enrich & strictly enforce subject-specific faculty scope
  const enrichedAll: any[] = [];
  for (const s of rawSubs) {
    const reg = (s.user?.registrationNumber || "").toUpperCase();
    const subjCode = normalizeSubjectCode(s);
    const subjAlloc =
      (reg && subjCode ? allocByRegSubj.get(`${reg}:${subjCode}`) : undefined) ||
      (s.labAllocation
        ? {
            id: s.labAllocation.id,
            subjectCode: s.labAllocation.subjectCode,
            subjectName: s.labAllocation.subjectName,
            section: s.labAllocation.section,
            group: s.labAllocation.group,
            academicYear: s.labAllocation.academicYear,
            year: s.labAllocation.year,
            semester: s.labAllocation.semester,
            facultyId: s.labAllocation.facultyId,
            faculty: null as any,
          }
        : undefined) ||
      (reg ? firstAllocByReg.get(reg) : undefined);

    const effectiveSubjCode = subjCode || (subjAlloc?.subjectCode || "").toUpperCase() || "PRACTICE";
    const isAssigned =
      !isHod &&
      (subjCode
        ? assignedAllocKeys.has(`${reg}:${subjCode}`)
        : Boolean(reg && assignedRegSet.has(reg)));

    // Strict subject-specific visibility for faculty (ML faculty only sees ML, CNS only sees CNS!)
    if (!isHod && !isAssigned) continue;

    const maxMarks = Number(
      s.question?.labQuestions?.[0]?.marks ||
        s.question?.maxMarks ||
        s.question?.marks ||
        s.problem?.marks ||
        0
    );
    const obtainedMarks = Number(s.obtainedMarks ?? s.score ?? 0);
    const editCount = Number(s.decisionEditCount ?? 0);
    const editsRemaining = Math.max(0, 1 - editCount);
    const reviewStatus = (s.facultyReviewStatus || "PENDING_REVIEW") as FacultyReviewStatus;
    const isFinalLocked = editCount >= 1;
    const expNo = s.question?.labQuestions?.[0]?.orderIndex;

    enrichedAll.push({
      id: s.id,
      userId: s.userId,
      studentName: s.user?.fullName || "Unknown",
      registrationNumber: s.user?.registrationNumber || "—",
      academicYear: subjAlloc?.academicYear || null,
      year: subjAlloc?.year ?? s.user?.year ?? null,
      semester: subjAlloc?.semester ?? s.user?.semester ?? null,
      section: subjAlloc?.section || s.user?.section || null,
      group: subjAlloc?.group || null,
      subjectCode: effectiveSubjCode,
      subjectName:
        s.question?.subject?.name ||
        s.labSchedule?.subject?.name ||
        subjAlloc?.subjectName ||
        (effectiveSubjCode === "PRACTICE" ? "Practice Sandbox" : effectiveSubjCode),
      experimentId: s.questionId || s.problemId || null,
      experimentNo: typeof expNo === "number" ? expNo + 1 : null,
      experimentTitle: s.question?.title || s.problem?.title || "Practice Sandbox",
      problemTitle: s.question?.title || s.problem?.title || "Practice Sandbox",
      language: s.language,
      version: Number(s.version ?? 1),
      submittedAt: s.submittedAt.toISOString(),
      submittedAtIst: formatIst(s.submittedAt),
      processedAt: s.processedAt?.toISOString() || null,
      status: s.status, // compiler verdict
      executionTimeMs: s.executionTime ?? null,
      memoryUsedKb: s.memoryUsed ?? null,
      passedTestCases: Number(s.passedTestCases ?? 0),
      totalTestCases: Number(s.totalTestCases ?? 0),
      obtainedMarks,
      marksObtained: obtainedMarks,
      facultyAwardedMarks: s.facultyAwardedMarks != null ? Number(s.facultyAwardedMarks) : null,
      maxMarks,
      assignedFacultyName: subjAlloc?.faculty?.fullName || null,
      facultyReviewStatus: reviewStatus,
      facultyReviewedBy: s.facultyReviewedBy || null,
      facultyReviewerName: s.facultyReviewedBy ? reviewerNameById.get(s.facultyReviewedBy) || "Faculty" : null,
      facultyReviewedAt: s.facultyReviewedAt?.toISOString() || null,
      facultyReviewedAtIst: formatIst(s.facultyReviewedAt),
      facultyReviewRemarks: s.facultyReviewRemarks || null,
      decisionEditCount: editCount,
      decisionEditsRemaining: editsRemaining,
      isFinalLocked,
      canReview: isAssigned,
      canInitialReview: isAssigned && reviewStatus === "PENDING_REVIEW",
      canEditDecision: isAssigned && reviewStatus !== "PENDING_REVIEW" && editCount < 1,
      lastAudit: s.reviewAudits?.[0] || null,
    });
  }

  // Filter options gathered before applying secondary filters
  const filterOptions = {
    academicYears: Array.from(new Set(enrichedAll.map((r) => r.academicYear).filter(Boolean))).sort(),
    subjects: Array.from(
      new Map(enrichedAll.map((r) => [r.subjectCode, { code: r.subjectCode, name: r.subjectName }])).values()
    ).sort((a, b) => a.code.localeCompare(b.code)),
    sections: Array.from(new Set(enrichedAll.map((r) => r.section).filter(Boolean))).sort(),
    groups: Array.from(new Set(enrichedAll.map((r) => r.group).filter(Boolean))).sort(),
    experiments: Array.from(
      new Map(
        enrichedAll
          .filter((r) => r.experimentId)
          .map((r) => [r.experimentId, { id: r.experimentId, title: r.experimentTitle, subjectCode: r.subjectCode }])
      ).values()
    ),
    languages: Array.from(new Set(enrichedAll.map((r) => r.language).filter(Boolean))).sort(),
  };

  // Secondary academic filters
  const filtered = enrichedAll.filter((r) => {
    if (params.academicYear && params.academicYear !== "ALL" && r.academicYear !== params.academicYear) return false;
    if (params.year && params.year !== "ALL" && String(r.year) !== String(params.year)) return false;
    if (params.semester && params.semester !== "ALL" && String(r.semester) !== String(params.semester)) return false;
    if (params.subjectCode && params.subjectCode !== "ALL" && r.subjectCode !== params.subjectCode.toUpperCase()) return false;
    if (params.section && params.section !== "ALL" && String(r.section || "").toUpperCase() !== params.section.toUpperCase()) return false;
    if (params.group && params.group !== "ALL" && String(r.group || "").toUpperCase() !== params.group.toUpperCase()) return false;
    return true;
  });

  // Summary counts computed from filtered set
  const rejectedStudentExp = new Set<string>();
  const approvedStudentExp = new Set<string>();
  for (const r of filtered) {
    const key = `${r.userId}:${r.experimentId || r.id}`;
    if (r.facultyReviewStatus === "APPROVED") approvedStudentExp.add(key);
  }
  for (const r of filtered) {
    const key = `${r.userId}:${r.experimentId || r.id}`;
    if (r.facultyReviewStatus === "REJECTED" && !approvedStudentExp.has(key)) {
      rejectedStudentExp.add(key);
    }
  }

  const summary = {
    totalSubmissions: filtered.length,
    pendingReviews: filtered.filter((r) => r.facultyReviewStatus === "PENDING_REVIEW").length,
    approvedSubmissions: filtered.filter((r) => r.facultyReviewStatus === "APPROVED").length,
    rejectedSubmissions: filtered.filter((r) => r.facultyReviewStatus === "REJECTED").length,
    decisionEditsUsed: filtered.filter((r) => r.decisionEditCount >= 1).length,
    studentsRequiringResubmission: new Set(Array.from(rejectedStudentExp).map((k) => k.split(":")[0])).size,
  };

  // Optional grouped views (student-wise or experiment-wise)
  if (params.view === "students") {
    const byStudent = new Map<string, any>();
    for (const r of filtered) {
      const k = r.registrationNumber;
      const cur = byStudent.get(k) || {
        registrationNumber: r.registrationNumber,
        studentName: r.studentName,
        section: r.section,
        group: r.group,
        year: r.year,
        semester: r.semester,
        totalSubmissions: 0,
        pending: 0,
        approved: 0,
        rejected: 0,
        uniqueAccepted: new Set<string>(),
        uniqueApproved: new Set<string>(),
        latestSubmittedAtIst: r.submittedAtIst,
      };
      cur.totalSubmissions += 1;
      if (r.facultyReviewStatus === "PENDING_REVIEW") cur.pending += 1;
      if (r.facultyReviewStatus === "APPROVED") {
        cur.approved += 1;
        if (r.experimentId) cur.uniqueApproved.add(r.experimentId);
      }
      if (r.facultyReviewStatus === "REJECTED") cur.rejected += 1;
      if (r.status === "ACCEPTED" && r.experimentId) cur.uniqueAccepted.add(r.experimentId);
      byStudent.set(k, cur);
    }
    const grouped = Array.from(byStudent.values()).map((x) => ({
      ...x,
      uniqueAccepted: x.uniqueAccepted.size,
      uniqueApproved: x.uniqueApproved.size,
    }));
    return {
      rows: grouped.slice((safePage - 1) * safeLimit, safePage * safeLimit),
      summary,
      filters: filterOptions,
      isHodReadOnly: isHod,
      view: "students",
      pagination: {
        page: safePage,
        limit: safeLimit,
        total: grouped.length,
        totalPages: Math.max(1, Math.ceil(grouped.length / safeLimit)),
      },
    };
  }

  if (params.view === "experiments") {
    const byExp = new Map<string, any>();
    for (const r of filtered) {
      const k = `${r.subjectCode}:${r.experimentId || r.experimentTitle}`;
      const cur = byExp.get(k) || {
        experimentId: r.experimentId,
        experimentNo: r.experimentNo,
        experimentTitle: r.experimentTitle,
        subjectCode: r.subjectCode,
        subjectName: r.subjectName,
        totalSubmissions: 0,
        pending: 0,
        approved: 0,
        rejected: 0,
        uniqueStudents: new Set<string>(),
      };
      cur.totalSubmissions += 1;
      cur.uniqueStudents.add(r.registrationNumber);
      if (r.facultyReviewStatus === "PENDING_REVIEW") cur.pending += 1;
      if (r.facultyReviewStatus === "APPROVED") cur.approved += 1;
      if (r.facultyReviewStatus === "REJECTED") cur.rejected += 1;
      byExp.set(k, cur);
    }
    const grouped = Array.from(byExp.values()).map((x) => ({
      ...x,
      uniqueStudents: x.uniqueStudents.size,
    }));
    return {
      rows: grouped.slice((safePage - 1) * safeLimit, safePage * safeLimit),
      summary,
      filters: filterOptions,
      isHodReadOnly: isHod,
      view: "experiments",
      pagination: {
        page: safePage,
        limit: safeLimit,
        total: grouped.length,
        totalPages: Math.max(1, Math.ceil(grouped.length / safeLimit)),
      },
    };
  }

  const start = (safePage - 1) * safeLimit;
  return {
    rows: filtered.slice(start, start + safeLimit),
    summary,
    filters: filterOptions,
    isHodReadOnly: isHod,
    view: "submissions",
    pagination: {
      page: safePage,
      limit: safeLimit,
      total: filtered.length,
      totalPages: Math.max(1, Math.ceil(filtered.length / safeLimit)),
    },
  };
}

function emptyListPayload(page: number, limit: number) {
  return {
    rows: [],
    summary: {
      totalSubmissions: 0,
      pendingReviews: 0,
      approvedSubmissions: 0,
      rejectedSubmissions: 0,
      decisionEditsUsed: 0,
      studentsRequiringResubmission: 0,
    },
    filters: { academicYears: [], subjects: [], sections: [], groups: [], experiments: [], languages: [] },
    isHodReadOnly: false,
    view: "submissions",
    pagination: { page, limit, total: 0, totalPages: 1 },
  };
}

export async function getSubmissionReviewDetail(submissionId: string, actorId: string, actorRole: string) {
  const isHod = actorRole === "ADMIN" || actorRole === "SUPER_ADMIN";
  if (!isHod && actorRole !== "FACULTY") {
    throw new ApiError("Unauthorized", 403);
  }

  const sub = await prisma.submission.findUnique({
    where: { id: submissionId },
    include: {
      user: {
        select: {
          id: true,
          fullName: true,
          registrationNumber: true,
          email: true,
          year: true,
          semester: true,
          section: true,
          studentProfile: { select: { id: true } },
        },
      },
      problem: { select: { id: true, title: true, description: true, marks: true } },
      question: {
        select: {
          id: true,
          title: true,
          description: true,
          marks: true,
          maxMarks: true,
          subject: { select: { id: true, code: true, name: true } },
          labQuestions: { select: { orderIndex: true, marks: true }, take: 1, orderBy: { orderIndex: "asc" } },
        },
      },
      labSchedule: {
        select: {
          id: true,
          title: true,
          subject: { select: { id: true, code: true, name: true } },
        },
      },
      labAllocation: true,
      testResults: {
        orderBy: { createdAt: "asc" },
        include: { testCase: { select: { id: true, isHidden: true, marks: true, input: true, expectedOutput: true } } },
      },
      reviewAudits: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!sub) throw new ApiError("Submission not found", 404);

  const reg = (sub.user?.registrationNumber || "").toUpperCase();
  const subjCode = normalizeSubjectCode(sub);
  const subjAlloc =
    reg && subjCode
      ? await prisma.labAllocation.findFirst({
          where: { isActive: true, subjectCode: subjCode, student: { registrationNumber: reg } },
          include: { faculty: { select: { id: true, fullName: true, email: true } } },
        })
      : sub.labAllocation;

  let isAssignedFaculty = false;
  if (!isHod) {
    const { facultyIds } = await resolveActorFacultyMasters(actorId);
    if (!facultyIds.length) throw new ApiError("Faculty profile not mapped to any allocation.", 403);
    const assigned = await prisma.labAllocation.findFirst({
      where: {
        isActive: true,
        facultyId: { in: facultyIds },
        ...(subjCode ? { subjectCode: subjCode } : {}),
        student: { registrationNumber: reg },
      },
      select: { id: true },
    });
    if (!assigned) {
      throw new ApiError(
        "Only the faculty assigned to this student's subject allocation can view or review this submission.",
        403
      );
    }
    isAssignedFaculty = true;
  }

  const [history, violations, reviewerUser] = await Promise.all([
    prisma.submission.findMany({
      where: {
        userId: sub.userId,
        ...(sub.questionId ? { questionId: sub.questionId } : sub.problemId ? { problemId: sub.problemId } : {}),
      },
      select: {
        id: true,
        version: true,
        language: true,
        status: true,
        facultyReviewStatus: true,
        obtainedMarks: true,
        passedTestCases: true,
        totalTestCases: true,
        submittedAt: true,
        decisionEditCount: true,
      },
      orderBy: { submittedAt: "desc" },
      take: 20,
    }),
    sub.user?.studentProfile?.id
      ? prisma.violation.findMany({
          where: { studentId: sub.user.studentProfile.id },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: { id: true, type: true, description: true, reviewStatus: true, timestamp: true },
        })
      : Promise.resolve([]),
    sub.facultyReviewedBy
      ? prisma.user.findUnique({ where: { id: sub.facultyReviewedBy }, select: { fullName: true } })
      : Promise.resolve(null),
  ]);

  const maxMarks = Number(
    sub.question?.labQuestions?.[0]?.marks ||
      sub.question?.maxMarks ||
      sub.question?.marks ||
      sub.problem?.marks ||
      0
  );
  const editCount = Number(sub.decisionEditCount ?? 0);

  return {
    id: sub.id,
    code: sub.code,
    language: sub.language,
    version: Number(sub.version ?? 1),
    status: sub.status,
    obtainedMarks: Number(sub.obtainedMarks ?? sub.score ?? 0),
    facultyAwardedMarks: sub.facultyAwardedMarks != null ? Number(sub.facultyAwardedMarks) : null,
    maxMarks,
    passedTestCases: Number(sub.passedTestCases ?? 0),
    totalTestCases: Number(sub.totalTestCases ?? 0),
    executionTimeMs: sub.executionTime ?? null,
    memoryUsedKb: sub.memoryUsed ?? null,
    submittedAt: sub.submittedAt.toISOString(),
    submittedAtIst: formatIst(sub.submittedAt),
    processedAtIst: formatIst(sub.processedAt),
    student: {
      id: sub.user?.id,
      fullName: sub.user?.fullName || "Unknown",
      registrationNumber: sub.user?.registrationNumber || "—",
      academicYear: subjAlloc?.academicYear || null,
      year: subjAlloc?.year ?? sub.user?.year ?? null,
      semester: subjAlloc?.semester ?? sub.user?.semester ?? null,
      section: subjAlloc?.section || sub.user?.section || null,
      group: subjAlloc?.group || null,
    },
    subject: {
      code: subjCode || subjAlloc?.subjectCode || "PRACTICE",
      name:
        sub.question?.subject?.name ||
        sub.labSchedule?.subject?.name ||
        subjAlloc?.subjectName ||
        "Practice Sandbox",
    },
    experiment: {
      id: sub.questionId || sub.problemId || null,
      experimentNo: typeof sub.question?.labQuestions?.[0]?.orderIndex === "number"
        ? sub.question.labQuestions[0].orderIndex + 1
        : null,
      title: sub.question?.title || sub.problem?.title || "Practice Sandbox",
    },
    facultyReviewStatus: sub.facultyReviewStatus || "PENDING_REVIEW",
    facultyReviewedBy: sub.facultyReviewedBy,
    facultyReviewerName: reviewerUser?.fullName || null,
    facultyReviewedAt: sub.facultyReviewedAt?.toISOString() || null,
    facultyReviewedAtIst: formatIst(sub.facultyReviewedAt),
    facultyReviewRemarks: sub.facultyReviewRemarks || null,
    decisionEditCount: editCount,
    decisionEditsRemaining: Math.max(0, 1 - editCount),
    isFinalLocked: editCount >= 1,
    canReview: isAssignedFaculty,
    canInitialReview: isAssignedFaculty && (sub.facultyReviewStatus || "PENDING_REVIEW") === "PENDING_REVIEW",
    canEditDecision: isAssignedFaculty && (sub.facultyReviewStatus || "PENDING_REVIEW") !== "PENDING_REVIEW" && editCount < 1,
    isHodReadOnly: isHod,
    testResults: sub.testResults.map((tr, idx) => ({
      index: idx + 1,
      passed: tr.passed,
      status: tr.status,
      isHidden: Boolean(tr.testCase?.isHidden),
      marks: Number(tr.testCase?.marks ?? 0),
      executionTimeMs: tr.executionTime ?? null,
      input: tr.testCase?.input ?? null,
      expectedOutput: tr.testCase?.expectedOutput ?? null,
      output: tr.output ?? null,
      error: tr.error ?? null,
    })),
    reviewAudits: sub.reviewAudits.map((a) => ({
      id: a.id,
      action: a.action,
      actorName: a.actorName || "Faculty",
      actorRole: a.actorRole || "FACULTY",
      previousStatus: a.previousStatus,
      newStatus: a.newStatus,
      previousMarks: a.previousMarks != null ? Number(a.previousMarks) : null,
      newMarks: a.newMarks != null ? Number(a.newMarks) : null,
      reason: a.reason,
      editNumber: a.editNumber,
      createdAt: a.createdAt.toISOString(),
      createdAtIst: formatIst(a.createdAt),
    })),
    submissionHistory: history.map((h) => ({
      ...h,
      obtainedMarks: Number(h.obtainedMarks ?? 0),
      submittedAtIst: formatIst(h.submittedAt),
    })),
    violations: violations.map((v) => ({
      ...v,
      timestampIst: formatIst(v.timestamp),
    })),
  };
}

export async function reviewSubmissionDecision(
  submissionId: string,
  actorId: string,
  actorRole: string,
  input: { action: "APPROVE" | "REJECT"; remarks?: string; facultyMarks?: number | string | null }
) {
  if (actorRole === "ADMIN" || actorRole === "SUPER_ADMIN") {
    throw new ApiError(
      "HOD can monitor submissions and view history, but cannot approve, reject, or edit faculty decisions.",
      403
    );
  }
  if (actorRole !== "FACULTY") {
    throw new ApiError("Only assigned faculty can review submissions.", 403);
  }

  const nextStatus: FacultyReviewStatus = input.action === "APPROVE" ? "APPROVED" : "REJECTED";
  const remarks = (input.remarks || "").trim();
  const { actor, facultyIds } = await resolveActorFacultyMasters(actorId);
  if (!facultyIds.length) {
    throw new ApiError("Faculty account is not mapped to any subject allocation.", 403);
  }

  const now = new Date();

  const txResult = await prisma.$transaction(async (tx) => {
    const sub = await tx.submission.findUnique({
      where: { id: submissionId },
      include: {
        user: { select: { id: true, fullName: true, registrationNumber: true } },
        question: {
          select: {
            id: true,
            title: true,
            marks: true,
            maxMarks: true,
            subject: { select: { code: true } },
            labQuestions: { select: { orderIndex: true, marks: true }, take: 1, orderBy: { orderIndex: "asc" } },
          },
        },
        problem: { select: { id: true, title: true, marks: true } },
        labSchedule: { select: { subject: { select: { code: true } } } },
        labAllocation: { select: { id: true, subjectCode: true } },
      },
    });
    if (!sub) throw new ApiError("Submission not found", 404);

    const reg = (sub.user?.registrationNumber || "").toUpperCase();
    const subjCode = normalizeSubjectCode(sub);

    // Strictly verify subject-specific faculty assignment
    const alloc = await tx.labAllocation.findFirst({
      where: {
        isActive: true,
        facultyId: { in: facultyIds },
        ...(subjCode ? { subjectCode: subjCode } : {}),
        student: { registrationNumber: reg },
      },
      select: { id: true, subjectCode: true },
    });
    if (!alloc) {
      throw new ApiError(
        "Only the faculty assigned to this student's subject allocation can review this submission.",
        403
      );
    }

    const currentStatus = (sub.facultyReviewStatus || "PENDING_REVIEW") as FacultyReviewStatus;
    const isInitial = currentStatus === "PENDING_REVIEW";
    const expMaxMarks = Number(
      sub.question?.labQuestions?.[0]?.marks ||
        sub.question?.maxMarks ||
        sub.question?.marks ||
        sub.problem?.marks ||
        0
    );
    const automatedMarks = Number(sub.obtainedMarks ?? sub.score ?? 0);
    const previousMarks = sub.facultyAwardedMarks != null ? Number(sub.facultyAwardedMarks) : null;

    let awardedMarks: number | null = previousMarks;
    if (input.facultyMarks !== undefined && input.facultyMarks !== null && String(input.facultyMarks).trim() !== "") {
      const parsed = Number(input.facultyMarks);
      if (!Number.isFinite(parsed) || parsed < 0) {
        throw new ApiError("Faculty marks must be a non-negative number.", 400);
      }
      if (expMaxMarks > 0 && parsed > expMaxMarks) {
        throw new ApiError(`Faculty marks cannot exceed maximum marks (${expMaxMarks}).`, 400);
      }
      awardedMarks = Math.round(parsed * 100) / 100;
    } else if (nextStatus === "APPROVED" && isInitial) {
      awardedMarks = expMaxMarks > 0 ? Math.min(expMaxMarks, automatedMarks) : automatedMarks;
    } else if (nextStatus === "REJECTED" && isInitial) {
      awardedMarks = null;
    }

    if (isInitial) {
      if (nextStatus === "REJECTED" && !remarks) {
        throw new ApiError("A rejection reason is required.", 400);
      }
      const upd = await tx.submission.updateMany({
        where: { id: submissionId, facultyReviewStatus: "PENDING_REVIEW" },
        data: {
          facultyReviewStatus: nextStatus,
          facultyReviewedBy: actorId,
          facultyReviewedAt: now,
          facultyReviewRemarks: remarks || null,
          facultyAwardedMarks: awardedMarks,
          labAllocationId: sub.labAllocationId || alloc.id,
        },
      });
      if (upd.count === 0) {
        throw new ApiError("Submission was already reviewed concurrently. Please refresh.", 409);
      }
      await tx.submissionReviewAudit.create({
        data: {
          submissionId,
          actorId,
          actorName: actor.fullName,
          actorRole: actor.role,
          action: nextStatus === "APPROVED" ? "INITIAL_APPROVE" : "INITIAL_REJECT",
          previousStatus: "PENDING_REVIEW",
          newStatus: nextStatus,
          previousMarks: null,
          newMarks: awardedMarks,
          reason: remarks || (nextStatus === "APPROVED" ? `Approved with ${awardedMarks ?? automatedMarks} marks` : null),
          editNumber: 0,
        },
      });
    } else {
      // STRICT ONE-TIME DECISION & MARKS EDIT (atomic WHERE decisionEditCount = 0)
      const marksChanged = awardedMarks !== previousMarks;
      if (nextStatus === currentStatus && !marksChanged) {
        throw new ApiError("Change the decision or faculty marks before saving the edit.", 400);
      }
      if (!remarks) {
        throw new ApiError("A reason is mandatory for editing a faculty decision or marks.", 400);
      }
      const upd = await tx.submission.updateMany({
        where: {
          id: submissionId,
          decisionEditCount: 0,
          facultyReviewStatus: currentStatus,
        },
        data: {
          facultyReviewStatus: nextStatus,
          facultyReviewedBy: actorId,
          facultyReviewedAt: now,
          facultyReviewRemarks: remarks,
          facultyAwardedMarks: awardedMarks,
          decisionEditCount: { increment: 1 },
        },
      });
      if (upd.count === 0) {
        throw new ApiError(
          "Final Decision Locked: the one-time decision edit allowance (0/1) has already been used.",
          409
        );
      }
      await tx.submissionReviewAudit.create({
        data: {
          submissionId,
          actorId,
          actorName: actor.fullName,
          actorRole: actor.role,
          action:
            nextStatus === currentStatus
              ? "EDIT_MARKS"
              : currentStatus === "APPROVED"
              ? "EDIT_APPROVE_TO_REJECT"
              : "EDIT_REJECT_TO_APPROVE",
          previousStatus: currentStatus,
          newStatus: nextStatus,
          previousMarks,
          newMarks: awardedMarks,
          reason: remarks,
          editNumber: 1,
        },
      });
    }

    // Sync LabRecordEntry + LaboratoryRecord digital approval status
    const expNo =
      typeof sub.question?.labQuestions?.[0]?.orderIndex === "number"
        ? sub.question.labQuestions[0].orderIndex + 1
        : null;
    if (alloc.id && expNo) {
      const labRecord = await tx.laboratoryRecord.findFirst({
        where: { labAllocationId: alloc.id },
        select: { id: true },
      });
      if (labRecord) {
        const entry = await tx.labRecordEntry.findUnique({
          where: { laboratoryRecordId_experimentNo: { laboratoryRecordId: labRecord.id, experimentNo: expNo } },
          select: { id: true },
        });
        if (entry) {
          await tx.labRecordEntry.update({
            where: { id: entry.id },
            data: {
              entryApprovalStatus:
                nextStatus === "APPROVED"
                  ? LabRecordEntryApprovalStatus.APPROVED
                  : LabRecordEntryApprovalStatus.CORRECTION_REQUIRED,
              reviewedAt: now,
              reviewedBy: actorId,
              reviewReason: remarks || null,
              facultyRemarks: remarks || null,
            },
          });
          // Recompute overall LaboratoryRecord approval status
          const entries = await tx.labRecordEntry.findMany({
            where: { laboratoryRecordId: labRecord.id },
            select: { entryApprovalStatus: true },
          });
          const allApproved =
            entries.length > 0 &&
            entries.every((e) => e.entryApprovalStatus === LabRecordEntryApprovalStatus.APPROVED);
          await tx.laboratoryRecord.update({
            where: { id: labRecord.id },
            data: {
              approvalStatus: allApproved ? "APPROVED" : "PENDING",
              approvedAt: allApproved ? now : null,
              approvedBy: allApproved ? actorId : null,
            },
          });
        }
      }
    }

    const expTitle = sub.question?.title || sub.problem?.title || "Lab Experiment";
    const notifTitle =
      nextStatus === "APPROVED"
        ? `Submission Approved: ${expTitle}`
        : `Submission Rejected — Resubmission Required: ${expTitle}`;
    const notifContent =
      nextStatus === "APPROVED"
        ? `${actor.fullName} approved your submission${remarks ? `: ${remarks}` : "."}`
        : `${actor.fullName} rejected your submission. Reason: ${remarks}. Please review and resubmit.`;
    await tx.notification.create({
      data: {
        userId: sub.userId,
        type: nextStatus === "APPROVED" ? "INFO" : "WARNING",
        title: notifTitle,
        content: notifContent,
        link: "/student/labs",
      },
    });

    const finalSub = await tx.submission.findUnique({
      where: { id: submissionId },
      select: {
        id: true,
        userId: true,
        facultyReviewStatus: true,
        facultyReviewedBy: true,
        facultyReviewedAt: true,
        facultyReviewRemarks: true,
        facultyAwardedMarks: true,
        decisionEditCount: true,
      },
    });

    return {
      ...finalSub,
      previousStatus: currentStatus,
      isEdit: !isInitial,
      facultyReviewerName: actor.fullName,
      decisionEditsRemaining: Math.max(0, 1 - Number(finalSub?.decisionEditCount ?? 0)),
      isFinalLocked: Number(finalSub?.decisionEditCount ?? 0) >= 1,
      notifTitle,
      notifContent,
      subjectCode: subjCode || alloc.subjectCode,
    };
  });

  await Promise.all([
    invalidateCachePrefix(`student:${txResult.userId}`),
    invalidateCachePrefix("lab-records:"),
    invalidateCachePrefix("portal:"),
    invalidateCachePrefix("hod:"),
    invalidateCachePrefix("faculty:"),
    invalidateCachePrefix("leaderboard:"),
    invalidateCachePrefix("placement:"),
  ]).catch(() => {});
  triggerPlacementRecalc("submission_reviewed", { submissionId, userId: txResult.userId });

  try {
    const io = getIo();
    if (io) {
      io.to(`user:${txResult.userId}`).emit("submission:reviewed", {
        submissionId,
        status: txResult.facultyReviewStatus,
        reviewerName: txResult.facultyReviewerName,
        remarks: txResult.facultyReviewRemarks,
        decisionEditCount: txResult.decisionEditCount,
        isFinalLocked: txResult.isFinalLocked,
      });
      io.to(`user:${txResult.userId}`).emit("notification:new", {
        title: txResult.notifTitle,
        content: txResult.notifContent,
        link: "/student/labs",
      });
      io.emit("submission:reviewed", {
        submissionId,
        userId: txResult.userId,
        subjectCode: txResult.subjectCode,
        status: txResult.facultyReviewStatus,
        decisionEditCount: txResult.decisionEditCount,
      });
      io.emit("lab-record:updated", { userId: txResult.userId, subjectCode: txResult.subjectCode });
    }
  } catch {}

  return txResult;
}

export async function exportSubmissionsBuffer(
  params: SubmissionReviewListParams,
  format: "csv" | "xlsx" = "xlsx"
): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  const data = await listSubmissionsForReview({ ...params, page: 1, limit: 1000, view: "submissions" });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Submissions");
  ws.columns = [
    { header: "Reg. No", key: "registrationNumber", width: 16 },
    { header: "Student Name", key: "studentName", width: 26 },
    { header: "Academic Year", key: "academicYear", width: 14 },
    { header: "Year-Sem", key: "yearSem", width: 10 },
    { header: "Section", key: "section", width: 10 },
    { header: "Group", key: "group", width: 8 },
    { header: "Subject", key: "subjectCode", width: 10 },
    { header: "Exp #", key: "experimentNo", width: 8 },
    { header: "Experiment Title", key: "experimentTitle", width: 32 },
    { header: "Language", key: "language", width: 12 },
    { header: "Version", key: "version", width: 8 },
    { header: "Compiler Verdict", key: "status", width: 20 },
    { header: "Passed/Total", key: "tests", width: 12 },
    { header: "Marks", key: "marks", width: 12 },
    { header: "Faculty Review", key: "facultyReviewStatus", width: 16 },
    { header: "Edits Remaining", key: "editsRemaining", width: 14 },
    { header: "Reviewer", key: "facultyReviewerName", width: 22 },
    { header: "Remarks", key: "facultyReviewRemarks", width: 30 },
    { header: "Submitted (IST)", key: "submittedAtIst", width: 24 },
  ];
  for (const r of data.rows) {
    ws.addRow({
      registrationNumber: r.registrationNumber,
      studentName: r.studentName,
      academicYear: r.academicYear || "—",
      yearSem: r.year && r.semester ? `${r.year}-${r.semester}` : "—",
      section: r.section || "—",
      group: r.group || "—",
      subjectCode: r.subjectCode,
      experimentNo: r.experimentNo ?? "—",
      experimentTitle: r.experimentTitle,
      language: r.language,
      version: `v${r.version}`,
      status: r.status,
      tests: `${r.passedTestCases}/${r.totalTestCases}`,
      marks: `${r.obtainedMarks}/${r.maxMarks}`,
      facultyReviewStatus: r.facultyReviewStatus,
      editsRemaining: `${r.decisionEditsRemaining}/1`,
      facultyReviewerName: r.facultyReviewerName || "—",
      facultyReviewRemarks: r.facultyReviewRemarks || "",
      submittedAtIst: r.submittedAtIst,
    });
  }

  if (format === "csv") {
    const buf = Buffer.from(await wb.csv.writeBuffer());
    return {
      buffer: buf,
      mimeType: "text/csv; charset=utf-8",
      filename: "RGMCSE_Submissions_Report.csv",
    };
  }
  const buf = Buffer.from(await wb.xlsx.writeBuffer());
  return {
    buffer: buf,
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    filename: "RGMCSE_Submissions_Report.xlsx",
  };
}
