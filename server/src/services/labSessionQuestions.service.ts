import crypto from "crypto";
import { LabSessionStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export const UNPUBLISHED_LAB_QUESTIONS_MESSAGE =
  "Laboratory questions have not been published by your assigned faculty.";

interface Actor {
  id: string;
  role: string;
}

function isHodRole(role: string): boolean {
  const r = String(role || "").toUpperCase();
  return r === "ADMIN" || r === "SUPER_ADMIN";
}

async function resolveActorFacultyProfile(userId: string) {
  return prisma.facultyProfile.findUnique({
    where: { userId },
    select: { id: true, userId: true, employeeId: true, user: { select: { fullName: true, email: true } } },
  });
}

async function assertSessionAccess(scheduleId: string, actor: Actor) {
  const schedule = await prisma.labSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      subject: { select: { id: true, code: true, name: true } },
      section: { select: { id: true, code: true, name: true } },
      academicYear: { select: { id: true, name: true } },
      semester: { select: { id: true, name: true } },
      faculty: { include: { user: { select: { id: true, fullName: true, email: true } } } },
    },
  });
  if (!schedule) throw new ApiError("Laboratory session not found", 404);

  if (isHodRole(actor.role)) {
    return { schedule, facultyProfile: null, isHod: true };
  }

  const fp = await resolveActorFacultyProfile(actor.id);
  if (!fp || schedule.facultyId !== fp.id) {
    throw new ApiError(
      "Access denied: You can only manage laboratory questions for your own assigned sessions.",
      403
    );
  }
  return { schedule, facultyProfile: fp, isHod: false };
}

/**
 * Context dropdowns for Faculty/HOD Lab Questions Management.
 * Faculty sees ONLY their own assigned sessions & own/approved reusable questions.
 */
export async function getLabQuestionsContext(actor: Actor) {
  const isHod = isHodRole(actor.role);
  const fp = isHod ? null : await resolveActorFacultyProfile(actor.id);

  if (!isHod && !fp) {
    return { sessions: [], reusableQuestions: [], lockedFacultyId: null };
  }

  const [sessions, reusableQuestions] = await Promise.all([
    prisma.labSchedule.findMany({
      where: {
        isSuperseded: false,
        ...(fp ? { facultyId: fp.id } : {}),
      },
      include: {
        subject: { select: { id: true, code: true, name: true } },
        section: { select: { id: true, code: true, name: true } },
        academicYear: { select: { id: true, name: true } },
        semester: { select: { id: true, name: true } },
        faculty: { include: { user: { select: { id: true, fullName: true } } } },
        _count: { select: { labQuestions: true, labParticipants: true } },
      },
      orderBy: [{ scheduledStartAt: "asc" }],
      take: 250,
    }),
    // Reusable bank: strictly actor's OWN created questions (or all for HOD)
    prisma.question.findMany({
      where: isHod ? {} : { createdBy: actor.id },
      select: {
        id: true,
        title: true,
        difficulty: true,
        marks: true,
        maxMarks: true,
        supportedLanguages: true,
        subject: { select: { code: true, name: true } },
        _count: { select: { testCases: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 150,
    }),
  ]);

  return {
    lockedFacultyId: fp?.id || null,
    sessions: sessions.map((s) => ({
      id: s.id,
      title: s.title,
      weekNumber: s.weekNumber,
      status: s.status,
      scheduledStartAt: s.scheduledStartAt.toISOString(),
      scheduledEndAt: s.scheduledEndAt.toISOString(),
      subjectId: s.subject.id,
      subjectCode: s.subject.code,
      subjectName: s.subject.name,
      sectionId: s.section.id,
      sectionCode: s.section.code,
      groupName: s.groupName || "All",
      academicYearName: s.academicYear?.name || "",
      semesterName: s.semester?.name || "",
      facultyId: s.facultyId,
      facultyName: s.faculty?.user?.fullName || "Faculty",
      questionCount: s._count.labQuestions,
      eligibleStudents: s._count.labParticipants,
    })),
    reusableQuestions: reusableQuestions.map((q) => ({
      id: q.id,
      title: q.title,
      difficulty: q.difficulty,
      maxMarks: Number(q.maxMarks ?? q.marks ?? 20),
      subjectCode: q.subject?.code || null,
      testCaseCount: q._count.testCases,
      supportedLanguages: q.supportedLanguages,
    })),
  };
}

/**
 * List questions assigned strictly to ONE specific labScheduleId.
 * Never merges another faculty's or another section's questions.
 */
export async function listSessionQuestions(scheduleId: string, actor: Actor) {
  const { schedule } = await assertSessionAccess(scheduleId, actor);

  const items = await prisma.labQuestion.findMany({
    where: { labScheduleId: schedule.id },
    orderBy: [{ orderIndex: "asc" }, { createdAt: "asc" }],
    include: {
      question: {
        select: {
          id: true,
          title: true,
          description: true,
          inputFormat: true,
          outputFormat: true,
          constraints: true,
          difficulty: true,
          marks: true,
          maxMarks: true,
          supportedLanguages: true,
          evaluationMethod: true,
          testCases: {
            select: { id: true, isHidden: true, isSample: true, input: true, expectedOutput: true, marks: true },
            orderBy: { orderIndex: "asc" },
          },
        },
      },
    },
  });

  // Per-question submission completion counts scoped to THIS session's eligible participants
  const qIds = items.map((i) => i.questionId);
  const participantUsers = await prisma.labParticipant.findMany({
    where: { labScheduleId: schedule.id },
    select: { student: { select: { userId: true } } },
  });
  const eligibleUserIds = participantUsers.map((p) => p.student.userId).filter(Boolean);

  const acceptedCounts = new Map<string, number>();
  const attemptCounts = new Map<string, number>();
  if (qIds.length > 0 && eligibleUserIds.length > 0) {
    const subs = await prisma.submission.findMany({
      where: {
        userId: { in: eligibleUserIds },
        questionId: { in: qIds },
      },
      select: { userId: true, questionId: true, status: true },
    });
    const accSets = new Map<string, Set<string>>();
    const attSets = new Map<string, Set<string>>();
    for (const s of subs) {
      if (!s.questionId) continue;
      if (!attSets.has(s.questionId)) attSets.set(s.questionId, new Set());
      attSets.get(s.questionId)!.add(s.userId);
      if (s.status === "ACCEPTED") {
        if (!accSets.has(s.questionId)) accSets.set(s.questionId, new Set());
        accSets.get(s.questionId)!.add(s.userId);
      }
    }
    accSets.forEach((set, qid) => acceptedCounts.set(qid, set.size));
    attSets.forEach((set, qid) => attemptCounts.set(qid, set.size));
  }

  return {
    session: {
      id: schedule.id,
      title: schedule.title,
      weekNumber: schedule.weekNumber,
      status: schedule.status,
      subjectCode: schedule.subject.code,
      subjectName: schedule.subject.name,
      sectionCode: schedule.section.code,
      groupName: schedule.groupName || "All",
      facultyName: schedule.faculty?.user?.fullName || "Faculty",
      eligibleStudents: eligibleUserIds.length,
    },
    questions: items.map((lq) => ({
      id: lq.id,
      labScheduleId: lq.labScheduleId,
      questionId: lq.questionId,
      orderIndex: lq.orderIndex,
      marks: lq.marks > 0 ? lq.marks : Number(lq.question.maxMarks ?? lq.question.marks ?? 20),
      isRequired: lq.isRequired,
      isPublished: lq.isPublished,
      publishedAt: lq.publishedAt ? lq.publishedAt.toISOString() : null,
      weekNumber: lq.weekNumber ?? schedule.weekNumber,
      title: lq.question.title,
      difficulty: lq.question.difficulty,
      description: lq.question.description,
      inputFormat: lq.question.inputFormat,
      outputFormat: lq.question.outputFormat,
      constraints: lq.question.constraints,
      supportedLanguages: lq.question.supportedLanguages,
      evaluationMethod: lq.question.evaluationMethod,
      testCaseCount: lq.question.testCases.length,
      publicTestCount: lq.question.testCases.filter((t) => !t.isHidden).length,
      hiddenTestCount: lq.question.testCases.filter((t) => t.isHidden).length,
      attemptedStudents: attemptCounts.get(lq.questionId) || 0,
      completedStudents: acceptedCounts.get(lq.questionId) || 0,
    })),
  };
}

/**
 * Assign an existing own question OR create a brand-new question directly inside
 * ONE authorized labScheduleId. Defaults to Draft (isPublished = false).
 */
export async function assignQuestionToSession(
  scheduleId: string,
  actor: Actor,
  payload: {
    questionId?: string;
    newQuestion?: {
      title: string;
      description: string;
      inputFormat?: string;
      outputFormat?: string;
      constraints?: string;
      difficulty?: string;
      marks?: number;
      supportedLanguages?: string[];
      evaluationMethod?: string;
      testCases?: Array<{
        input: string;
        expectedOutput: string;
        isHidden?: boolean;
        isSample?: boolean;
        marks?: number;
        explanation?: string;
      }>;
    };
    marks?: number;
    isRequired?: boolean;
    isPublished?: boolean;
  }
) {
  const { schedule, facultyProfile, isHod } = await assertSessionAccess(scheduleId, actor);

  let targetQuestionId = payload.questionId;

  if (!targetQuestionId && payload.newQuestion) {
    const nq = payload.newQuestion;
    const title = String(nq.title || "").trim();
    const description = String(nq.description || "").trim();
    if (!title || !description) {
      throw new ApiError("Question title and problem statement are required", 400);
    }
    const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48)}-${crypto.randomBytes(3).toString("hex")}`;
    const qMarks = Math.max(1, Number(nq.marks ?? payload.marks ?? 20));
    const createdQ = await prisma.question.create({
      data: {
        title,
        slug,
        description,
        inputFormat: nq.inputFormat || null,
        outputFormat: nq.outputFormat || null,
        constraints: nq.constraints || null,
        difficulty: String(nq.difficulty || "MEDIUM").toUpperCase(),
        source: "MANUAL",
        subjectId: schedule.subjectId,
        marks: qMarks,
        maxMarks: qMarks,
        supportedLanguages:
          Array.isArray(nq.supportedLanguages) && nq.supportedLanguages.length > 0
            ? nq.supportedLanguages
            : ["PYTHON", "C", "CPP", "JAVA", "JAVASCRIPT"],
        evaluationMethod: String(nq.evaluationMethod || "EXACT").toUpperCase(),
        isPublished: false, // visibility is controlled per-session by LabQuestion.isPublished!
        isApproved: true,
        createdBy: actor.id,
        testCases:
          Array.isArray(nq.testCases) && nq.testCases.length > 0
            ? {
                create: nq.testCases.map((tc, i) => ({
                  input: tc.input ?? "",
                  expectedOutput: tc.expectedOutput ?? "",
                  isHidden: Boolean(tc.isHidden),
                  isSample: tc.isSample !== undefined ? Boolean(tc.isSample) : !tc.isHidden,
                  marks: Number(tc.marks ?? Math.round((qMarks / nq.testCases!.length) * 100) / 100),
                  explanation: tc.explanation || null,
                  orderIndex: i,
                })),
              }
            : undefined,
      },
    });
    targetQuestionId = createdQ.id;
  }

  if (!targetQuestionId) {
    throw new ApiError("Provide either an existing questionId or newQuestion payload", 400);
  }

  // Strictly prevent faculty from grabbing another faculty member's private question
  if (!isHod && payload.questionId) {
    const existingQ = await prisma.question.findUnique({
      where: { id: targetQuestionId },
      select: { id: true, createdBy: true, isApproved: true },
    });
    if (!existingQ) throw new ApiError("Question not found", 404);
    if (existingQ.createdBy && existingQ.createdBy !== actor.id) {
      throw new ApiError(
        "Access denied: You cannot assign another faculty member's private question.",
        403
      );
    }
  }

  const maxOrder = await prisma.labQuestion.aggregate({
    where: { labScheduleId: schedule.id },
    _max: { orderIndex: true },
  });
  const nextOrder = (maxOrder._max.orderIndex ?? -1) + 1;
  const shouldPublish = Boolean(payload.isPublished);

  const lq = await prisma.labQuestion.upsert({
    where: { labScheduleId_questionId: { labScheduleId: schedule.id, questionId: targetQuestionId } },
    create: {
      labScheduleId: schedule.id,
      questionId: targetQuestionId,
      orderIndex: nextOrder,
      marks: Number(payload.marks ?? 20),
      isRequired: payload.isRequired !== false,
      isPublished: shouldPublish,
      publishedAt: shouldPublish ? new Date() : null,
      assignedByFacultyId: facultyProfile?.id ?? schedule.facultyId,
      weekNumber: schedule.weekNumber,
    },
    update: {
      marks: payload.marks !== undefined ? Number(payload.marks) : undefined,
      isRequired: payload.isRequired !== undefined ? Boolean(payload.isRequired) : undefined,
      isPublished: payload.isPublished !== undefined ? shouldPublish : undefined,
      publishedAt: payload.isPublished !== undefined ? (shouldPublish ? new Date() : null) : undefined,
    },
    include: { question: { select: { id: true, title: true, difficulty: true } } },
  });

  await prisma.auditLog.create({
    data: {
      actorId: actor.id,
      action: shouldPublish ? "LAB_QUESTION_PUBLISHED" : "LAB_QUESTION_ASSIGNED",
      resource: "LabQuestion",
      resourceId: lq.id,
      details: {
        labScheduleId: schedule.id,
        facultyId: schedule.facultyId,
        sectionCode: schedule.section.code,
        weekNumber: schedule.weekNumber,
        questionId: targetQuestionId,
        isPublished: lq.isPublished,
      },
    },
  });

  return lq;
}

export async function updateSessionQuestion(
  labQuestionId: string,
  actor: Actor,
  patch: { marks?: number; isRequired?: boolean; isPublished?: boolean; orderIndex?: number }
) {
  const existing = await prisma.labQuestion.findUnique({ where: { id: labQuestionId } });
  if (!existing) throw new ApiError("Lab question assignment not found", 404);
  await assertSessionAccess(existing.labScheduleId, actor);

  const data: Prisma.LabQuestionUpdateInput = {};
  if (patch.marks !== undefined) data.marks = Math.max(0, Number(patch.marks));
  if (patch.isRequired !== undefined) data.isRequired = Boolean(patch.isRequired);
  if (patch.orderIndex !== undefined) data.orderIndex = Math.max(0, Math.trunc(Number(patch.orderIndex)));
  if (patch.isPublished !== undefined) {
    data.isPublished = Boolean(patch.isPublished);
    data.publishedAt = patch.isPublished ? new Date() : null;
  }

  return prisma.labQuestion.update({
    where: { id: labQuestionId },
    data,
    include: { question: { select: { id: true, title: true, difficulty: true } } },
  });
}

export async function deleteSessionQuestion(labQuestionId: string, actor: Actor) {
  const existing = await prisma.labQuestion.findUnique({ where: { id: labQuestionId } });
  if (!existing) throw new ApiError("Lab question assignment not found", 404);
  await assertSessionAccess(existing.labScheduleId, actor);

  if (existing.isPublished) {
    throw new ApiError(
      "Published session questions cannot be deleted. Unpublish first to protect historical submissions.",
      400
    );
  }
  await prisma.labQuestion.delete({ where: { id: labQuestionId } });
  return { deleted: true, id: labQuestionId };
}

export async function reorderSessionQuestions(
  scheduleId: string,
  actor: Actor,
  orderedIds: string[]
) {
  await assertSessionAccess(scheduleId, actor);
  if (!Array.isArray(orderedIds) || orderedIds.length === 0) {
    throw new ApiError("orderedIds array is required", 400);
  }
  await prisma.$transaction(
    orderedIds.map((id, idx) =>
      prisma.labQuestion.updateMany({
        where: { id, labScheduleId: scheduleId },
        data: { orderIndex: idx },
      })
    )
  );
  return { reordered: true, count: orderedIds.length };
}

/**
 * Intentional one-way copy of OWN questions from one authorized session to another.
 * Never auto-synchronizes after copying.
 */
export async function copySessionQuestions(
  sourceScheduleId: string,
  targetScheduleId: string,
  actor: Actor
) {
  if (sourceScheduleId === targetScheduleId) {
    throw new ApiError("Source and target sessions must be different", 400);
  }
  await assertSessionAccess(sourceScheduleId, actor);
  const { schedule: targetSchedule, facultyProfile } = await assertSessionAccess(targetScheduleId, actor);

  const sourceItems = await prisma.labQuestion.findMany({
    where: { labScheduleId: sourceScheduleId },
    orderBy: [{ orderIndex: "asc" }],
  });
  if (sourceItems.length === 0) {
    throw new ApiError("Source session has no questions to copy", 400);
  }

  let copiedCount = 0;
  for (const item of sourceItems) {
    try {
      await prisma.labQuestion.upsert({
        where: {
          labScheduleId_questionId: { labScheduleId: targetScheduleId, questionId: item.questionId },
        },
        create: {
          labScheduleId: targetScheduleId,
          questionId: item.questionId,
          orderIndex: item.orderIndex,
          marks: item.marks,
          isRequired: item.isRequired,
          isPublished: false, // always copied as independent Draft!
          publishedAt: null,
          assignedByFacultyId: facultyProfile?.id ?? targetSchedule.facultyId,
          weekNumber: targetSchedule.weekNumber,
        },
        update: {}, // never overwrite existing target customizations!
      });
      copiedCount += 1;
    } catch {
      // skip duplicate gracefully
    }
  }

  return { copiedCount, targetScheduleId, autoSynced: false };
}

/**
 * Strict student query: returns ONLY published questions belonging to the student's
 * OWN active LabAllocation (matching assigned faculty + subject + section + session).
 * NEVER falls back to another faculty's or another section's questions!
 */
export async function getStudentAllocatedSessionQuestions(
  userId: string,
  subjectCode?: string
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, registrationNumber: true },
  });
  if (!user?.registrationNumber) {
    return { allocated: false, message: UNPUBLISHED_LAB_QUESTIONS_MESSAGE, sessions: [], questions: [] };
  }

  const master = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber },
    include: {
      allocations: {
        where: {
          isActive: true,
          ...(subjectCode ? { subjectCode: { equals: subjectCode.trim().toUpperCase(), mode: "insensitive" } } : {}),
        },
        include: { faculty: { select: { id: true, fullName: true, email: true, employeeId: true } } },
      },
    },
  });

  const allocs = master?.allocations || [];
  if (allocs.length === 0) {
    return { allocated: false, message: "No active laboratory allocation found.", sessions: [], questions: [] };
  }

  const now = new Date();
  const matchedSessionIds: string[] = [];

  for (const alloc of allocs) {
    // Resolve exact FacultyProfile by matching email/employeeId
    const facProfile = await prisma.facultyProfile.findFirst({
      where: {
        OR: [
          ...(alloc.faculty?.email ? [{ user: { email: { equals: alloc.faculty.email, mode: "insensitive" as const } } }] : []),
          ...(alloc.faculty?.employeeId ? [{ employeeId: { equals: alloc.faculty.employeeId, mode: "insensitive" as const } }] : []),
        ],
      },
      select: { id: true },
    });
    if (!facProfile) continue;

    const sessions = await prisma.labSchedule.findMany({
      where: {
        facultyId: facProfile.id,
        subject: { code: { equals: alloc.subjectCode, mode: "insensitive" } },
        ...(alloc.section ? { section: { code: { equals: alloc.section, mode: "insensitive" } } } : {}),
        status: { notIn: [LabSessionStatus.CANCELLED, LabSessionStatus.RESCHEDULED] },
        isSuperseded: false,
        // Never expose future-week questions before the scheduled session starts!
        scheduledStartAt: { lte: now },
      },
      select: { id: true },
    });
    for (const s of sessions) matchedSessionIds.push(s.id);
  }

  if (matchedSessionIds.length === 0) {
    return {
      allocated: true,
      message: UNPUBLISHED_LAB_QUESTIONS_MESSAGE,
      sessions: [],
      questions: [],
    };
  }

  const labQuestions = await prisma.labQuestion.findMany({
    where: {
      labScheduleId: { in: matchedSessionIds },
      isPublished: true, // strictly published only!
    },
    orderBy: [{ labSchedule: { scheduledStartAt: "asc" } }, { orderIndex: "asc" }],
    include: {
      labSchedule: {
        select: {
          id: true,
          title: true,
          weekNumber: true,
          status: true,
          scheduledStartAt: true,
          subject: { select: { code: true, name: true } },
          section: { select: { code: true } },
          faculty: { include: { user: { select: { fullName: true } } } },
        },
      },
      question: {
        select: {
          id: true,
          title: true,
          description: true,
          inputFormat: true,
          outputFormat: true,
          constraints: true,
          difficulty: true,
          marks: true,
          maxMarks: true,
          supportedLanguages: true,
          testCases: {
            where: { isHidden: false }, // NEVER expose hidden test cases!
            orderBy: { orderIndex: "asc" },
            select: { input: true, expectedOutput: true, explanation: true },
          },
        },
      },
    },
  });

  if (labQuestions.length === 0) {
    return {
      allocated: true,
      message: UNPUBLISHED_LAB_QUESTIONS_MESSAGE,
      sessions: [],
      questions: [],
    };
  }

  const qIds = Array.from(new Set(labQuestions.map((lq) => lq.questionId)));
  const acceptedSet = new Set(
    (
      await prisma.submission.findMany({
        where: { userId, questionId: { in: qIds }, status: "ACCEPTED" },
        select: { questionId: true },
      })
    ).map((s) => s.questionId)
  );

  return {
    allocated: true,
    message: null,
    questions: labQuestions.map((lq) => ({
      labQuestionId: lq.id,
      labScheduleId: lq.labScheduleId,
      weekNumber: lq.weekNumber ?? lq.labSchedule.weekNumber,
      sessionTitle: lq.labSchedule.title,
      sessionStatus: lq.labSchedule.status,
      subjectCode: lq.labSchedule.subject.code,
      subjectName: lq.labSchedule.subject.name,
      sectionCode: lq.labSchedule.section.code,
      facultyName: lq.labSchedule.faculty?.user?.fullName || "Faculty",
      questionId: lq.questionId,
      orderIndex: lq.orderIndex,
      title: lq.question.title,
      difficulty: lq.question.difficulty,
      description: lq.question.description,
      inputFormat: lq.question.inputFormat,
      outputFormat: lq.question.outputFormat,
      constraints: lq.question.constraints,
      maxMarks: lq.marks > 0 ? lq.marks : Number(lq.question.maxMarks ?? lq.question.marks ?? 20),
      supportedLanguages: lq.question.supportedLanguages,
      publicSamples: lq.question.testCases,
      completed: acceptedSet.has(lq.questionId),
    })),
  };
}

/**
 * HOD Monitoring: faculty-wise, section-wise, week-wise question uploads
 * plus legacy common questions flagged for review (never auto-assigned!).
 */
export async function getHodLabQuestionsMonitoring() {
  const [sessions, assignedQuestionIds] = await Promise.all([
    prisma.labSchedule.findMany({
      where: {
        isSuperseded: false,
        status: { not: LabSessionStatus.CANCELLED },
      },
      include: {
        subject: { select: { code: true, name: true } },
        section: { select: { code: true } },
        faculty: { include: { user: { select: { fullName: true } } } },
        labQuestions: { select: { id: true, isPublished: true, questionId: true } },
        _count: { select: { labParticipants: true } },
      },
      orderBy: [{ scheduledStartAt: "asc" }],
      take: 300,
    }),
    prisma.labQuestion.findMany({ select: { questionId: true }, distinct: ["questionId"] }),
  ]);

  const assignedSet = new Set(assignedQuestionIds.map((a) => a.questionId));
  const legacyUnassignedQuestions = await prisma.question.findMany({
    where: {
      subjectId: { not: null },
      ...(assignedSet.size > 0 ? { id: { notIn: Array.from(assignedSet) } } : {}),
    },
    select: {
      id: true,
      title: true,
      difficulty: true,
      isPublished: true,
      subject: { select: { code: true, name: true } },
      createdAt: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const rows = sessions.map((s) => {
    const total = s.labQuestions.length;
    const published = s.labQuestions.filter((q) => q.isPublished).length;
    const draft = total - published;
    return {
      scheduleId: s.id,
      facultyId: s.facultyId,
      facultyName: s.faculty?.user?.fullName || "Faculty",
      subjectCode: s.subject.code,
      subjectName: s.subject.name,
      sectionCode: s.section.code,
      groupName: s.groupName || "All",
      weekNumber: s.weekNumber,
      sessionTitle: s.title,
      scheduledStartAt: s.scheduledStartAt.toISOString(),
      status: s.status,
      uploadedQuestions: total,
      publishedQuestions: published,
      draftQuestions: draft,
      pendingUpload: published === 0,
      eligibleStudents: s._count.labParticipants,
    };
  });

  return {
    rows,
    pendingUploadCount: rows.filter((r) => r.pendingUpload).length,
    legacyUnassignedQuestions: legacyUnassignedQuestions.map((q) => ({
      id: q.id,
      title: q.title,
      subjectCode: q.subject?.code || null,
      subjectName: q.subject?.name || null,
      difficulty: q.difficulty,
      isPublished: q.isPublished,
      reviewReason: "Legacy subject-level question — not attributed to a specific faculty/section/session",
    })),
  };
}
