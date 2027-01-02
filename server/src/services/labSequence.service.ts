import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { formatFacultyName } from "../utils/formatters";
import { getAssignedExperimentsForSubject } from "./labRecord.service";
import { getStudentLabAccessForAllocation } from "./labSessionAccess.service";

export type LabProgramProgressStatus =
  | "NOT_ATTEMPTED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "PENDING_FACULTY_REVIEW"
  | "APPROVED"
  | "REJECTED";

export async function getStudentLabSequence(
  userId: string,
  params: { subjectCode?: string; problemId?: string }
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, registrationNumber: true, role: true },
  });
  if (!user || !user.registrationNumber) {
    throw new ApiError("Student account not found", 404);
  }

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber },
    include: {
      allocations: {
        where: { isActive: true },
        include: {
          faculty: {
            select: { id: true, fullName: true, title: true, email: true, employeeId: true },
          },
        },
        orderBy: { subjectCode: "asc" },
      },
    },
  });

  if (!studentMaster) {
    return {
      allocated: false,
      allocatedSubjects: [],
      subjectCode: params.subjectCode?.toUpperCase() || null,
      subjectName: null,
      facultyName: null,
      labSection: null,
      labGroup: null,
      programs: [],
      progress: {
        totalPrograms: 0,
        submittedCount: 0,
        acceptedCount: 0,
        facultyApprovedCount: 0,
        pendingReviewCount: 0,
        rejectedCount: 0,
        inProgressCount: 0,
        notAttemptedCount: 0,
      },
      currentIndex: -1,
      currentNumber: 0,
      previousProgram: null,
      nextProgram: null,
      requireApprovalToAdvance: false,
    };
  }

  const activeAllocs = studentMaster.allocations;
  const allocatedSubjects = activeAllocs.map((a) => ({
    subjectCode: a.subjectCode.toUpperCase(),
    subjectName: a.subjectName,
    section: a.section || null,
    group: a.group,
    facultyName: a.faculty ? formatFacultyName(a.faculty.title, a.faculty.fullName) : "Not Assigned",
  }));

  const reqSubject = params.subjectCode ? params.subjectCode.trim().toUpperCase() : "";
  const reqProblemId = params.problemId ? params.problemId.trim() : "";

  // If a problemId is explicitly requested, ensure if it belongs to a lab subject (e.g. ML/CNS)
  // that the student has a confirmed active LabAllocation for that subject!
  let targetAlloc = reqSubject
    ? activeAllocs.find((a) => a.subjectCode.toUpperCase() === reqSubject) || null
    : null;

  if (reqProblemId) {
    const q = await prisma.question.findUnique({
      where: { id: reqProblemId },
      select: { id: true, isPublished: true, subject: { select: { code: true, name: true } } },
    });
    if (q?.subject?.code) {
      const qSubjCode = q.subject.code.toUpperCase();
      const matched = activeAllocs.find((a) => a.subjectCode.toUpperCase() === qSubjCode);
      if (!matched) {
        throw new ApiError(
          `Access denied: You are not allocated to ${qSubjCode} laboratory.`,
          403
        );
      }
      targetAlloc = matched;
    } else if (!targetAlloc && activeAllocs.length > 0) {
      // Check if problemId appears inside any allocated lab's experiments
      for (const a of activeAllocs) {
        const exps = await getAssignedExperimentsForSubject(a.subjectCode, a.subjectName);
        if (exps.some((e) => e.id === reqProblemId)) {
          targetAlloc = a;
          break;
        }
      }
    }
  }

  if (reqSubject && !targetAlloc) {
    throw new ApiError(
      `Access denied: You are not allocated to ${reqSubject} laboratory.`,
      403
    );
  }

  if (!targetAlloc && activeAllocs.length > 0 && !reqProblemId) {
    targetAlloc = activeAllocs[0];
  }

  if (!targetAlloc) {
    return {
      allocated: false,
      allocatedSubjects,
      subjectCode: reqSubject || null,
      subjectName: null,
      facultyName: null,
      labSection: null,
      labGroup: null,
      programs: [],
      progress: {
        totalPrograms: 0,
        submittedCount: 0,
        acceptedCount: 0,
        facultyApprovedCount: 0,
        pendingReviewCount: 0,
        rejectedCount: 0,
        inProgressCount: 0,
        notAttemptedCount: 0,
      },
      currentIndex: -1,
      currentNumber: 0,
      previousProgram: null,
      nextProgram: null,
      requireApprovalToAdvance: false,
    };
  }

  const experiments = await getAssignedExperimentsForSubject(
    targetAlloc.subjectCode,
    targetAlloc.subjectName
  );

  const qIds = experiments.filter((e) => e.sourceType === "QUESTION").map((e) => e.id);
  const pIds = experiments.filter((e) => e.sourceType === "PROBLEM").map((e) => e.id);

  const [submissions, drafts] = await Promise.all([
    qIds.length > 0 || pIds.length > 0
      ? prisma.submission.findMany({
          where: {
            userId,
            OR: [
              ...(qIds.length > 0 ? [{ questionId: { in: qIds } }] : []),
              ...(pIds.length > 0 ? [{ problemId: { in: pIds } }] : []),
            ],
          },
          orderBy: { submittedAt: "desc" },
          select: {
            id: true,
            problemId: true,
            questionId: true,
            status: true,
            facultyReviewStatus: true,
            score: true,
            obtainedMarks: true,
            passedTestCases: true,
            totalTestCases: true,
            submittedAt: true,
          },
        })
      : Promise.resolve([]),
    pIds.length > 0
      ? prisma.codeDraft.findMany({
          where: { userId, problemId: { in: pIds } },
          select: { problemId: true, code: true },
        })
      : Promise.resolve([]),
  ]);

  const subsByExpId = new Map<string, typeof submissions>();
  for (const s of submissions) {
    const key = s.questionId || s.problemId || "";
    if (!key) continue;
    const arr = subsByExpId.get(key) || [];
    arr.push(s);
    subsByExpId.set(key, arr);
  }
  const draftSet = new Set(
    drafts.filter((d) => String(d.code || "").trim().length > 0).map((d) => d.problemId)
  );

  let submittedCount = 0;
  let acceptedCount = 0;
  let facultyApprovedCount = 0;
  let pendingReviewCount = 0;
  let rejectedCount = 0;
  let inProgressCount = 0;
  let notAttemptedCount = 0;

  const programs = experiments.map((exp, idx) => {
    const expSubs = subsByExpId.get(exp.id) || [];
    const latest = expSubs[0] || null;
    const hasSubmitted = expSubs.length > 0;
    const hasAccepted = expSubs.some((s) => s.status === "ACCEPTED");
    const hasApproved = expSubs.some((s) => s.facultyReviewStatus === "APPROVED");
    const latestReview = latest?.facultyReviewStatus || null;
    const isRejected = !hasApproved && latestReview === "REJECTED";
    const isPendingReview =
      !hasApproved && !isRejected && hasSubmitted && (latestReview === "PENDING_REVIEW" || !latestReview);
    const hasDraft = draftSet.has(exp.id);

    let status: LabProgramProgressStatus;
    if (hasApproved) {
      status = "APPROVED";
      facultyApprovedCount += 1;
    } else if (isRejected) {
      status = "REJECTED";
      rejectedCount += 1;
    } else if (isPendingReview) {
      status = "PENDING_FACULTY_REVIEW";
      pendingReviewCount += 1;
    } else if (hasSubmitted) {
      status = "SUBMITTED";
    } else if (hasDraft) {
      status = "IN_PROGRESS";
      inProgressCount += 1;
    } else {
      status = "NOT_ATTEMPTED";
      notAttemptedCount += 1;
    }

    if (hasSubmitted) submittedCount += 1;
    if (hasAccepted) acceptedCount += 1;

    return {
      id: exp.id,
      sourceType: exp.sourceType,
      experimentNumber: idx + 1,
      title: exp.title,
      difficulty: exp.difficulty || "MEDIUM",
      description: exp.description || "",
      inputFormat: exp.inputFormat || null,
      outputFormat: exp.outputFormat || null,
      constraints: exp.constraints || null,
      maxMarks: Number(exp.maxMarks || 10),
      supportedLanguages: exp.supportedLanguages || ["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"],
      // Public sample test case only — never expose hidden test cases or reference solutions!
      sampleInput: exp.sampleInput ?? null,
      sampleOutput: exp.sampleOutput ?? null,
      status,
      submitted: hasSubmitted,
      accepted: hasAccepted,
      facultyApproved: hasApproved,
      pendingReview: isPendingReview,
      rejected: isRejected,
      hasDraft,
      latestVerdict: latest?.status || null,
      latestFacultyReviewStatus: latestReview,
      latestMarks:
        latest?.obtainedMarks !== null && latest?.obtainedMarks !== undefined
          ? Number(latest.obtainedMarks)
          : latest?.score ?? null,
      passedTestCases: latest?.passedTestCases ?? null,
      totalTestCases: latest?.totalTestCases ?? null,
    };
  });

  const currentIndex = reqProblemId ? programs.findIndex((p) => p.id === reqProblemId) : -1;
  const prev = currentIndex > 0 ? programs[currentIndex - 1] : null;
  const next = currentIndex >= 0 && currentIndex < programs.length - 1 ? programs[currentIndex + 1] : null;

  const labAccess = await getStudentLabAccessForAllocation({
    subjectCode: targetAlloc.subjectCode,
    section: targetAlloc.section,
    facultyId: targetAlloc.facultyId,
    faculty: targetAlloc.faculty ? { email: targetAlloc.faculty.email, employeeId: targetAlloc.faculty.employeeId } : null,
  });

  return {
    allocated: true,
    allocatedSubjects,
    subjectCode: targetAlloc.subjectCode.toUpperCase(),
    subjectName: targetAlloc.subjectName,
    facultyName: targetAlloc.faculty
      ? formatFacultyName(targetAlloc.faculty.title, targetAlloc.faculty.fullName)
      : "Not Assigned",
    labSection: targetAlloc.section || null,
    labGroup: targetAlloc.group,
    labAccess,
    programs,
    progress: {
      totalPrograms: programs.length,
      submittedCount,
      acceptedCount,
      facultyApprovedCount,
      pendingReviewCount,
      rejectedCount,
      inProgressCount,
      notAttemptedCount,
    },
    currentIndex,
    currentNumber: currentIndex >= 0 ? currentIndex + 1 : 0,
    previousProgram: prev ? { id: prev.id, title: prev.title, experimentNumber: prev.experimentNumber } : null,
    nextProgram: next ? { id: next.id, title: next.title, experimentNumber: next.experimentNumber } : null,
    requireApprovalToAdvance: false,
  };
}
