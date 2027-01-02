import { LabSessionStatus } from "@prisma/client";
import type { Server as IOServer } from "socket.io";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

let accessIoRef: IOServer | null = null;

export function setLabAccessIo(io: IOServer | null) {
  accessIoRef = io;
}

export const OFFICIAL_LAB_SUBJECT_CODES = new Set(["ML", "CNS", "OS", "DBMS"]);

export const LAB_LOCK_MESSAGES = {
  ENDED:
    "Your laboratory session has ended. This experiment will unlock during your next authorized laboratory session.",
  PAUSED:
    "Your laboratory session is currently paused by your faculty. Code execution and submissions are temporarily locked.",
  CANCELLED:
    "Your laboratory session has been cancelled. This experiment will unlock during your next authorized laboratory session.",
  SCHEDULED:
    "Your laboratory session has not started yet. This experiment will unlock when your authorized laboratory session becomes active.",
  WAITING:
    "No active laboratory session is running for your assigned faculty and section. This experiment will unlock during your next authorized laboratory session.",
  UNPUBLISHED:
    "Laboratory questions have not been published by your assigned faculty.",
} as const;

export type LabAccessStatusKey =
  | "ACTIVE"
  | "PAUSED"
  | "SCHEDULED"
  | "ENDED"
  | "CANCELLED"
  | "WAITING";

export interface LabSessionSummary {
  id: string;
  title: string;
  weekNumber: number | null;
  status: string;
  scheduledStartAt: string;
  scheduledEndAt: string;
  endedAt: string | null;
  subjectCode: string;
  sectionCode: string;
}

export interface StudentLabAccessState {
  subjectCode: string;
  accessStatus: LabAccessStatusKey;
  statusLabel: string;
  isLocked: boolean;
  lockReason: string | null;
  activeSession: LabSessionSummary | null;
  nextSession: LabSessionSummary | null;
  latestSession: LabSessionSummary | null;
}

export function isSessionActiveStatus(status: string | LabSessionStatus): boolean {
  const s = String(status || "").toUpperCase();
  return s === "ACTIVE" || s === "ONGOING" || s === "FEEDBACK_OPEN";
}

export function isSessionEndedStatus(status: string | LabSessionStatus): boolean {
  const s = String(status || "").toUpperCase();
  return s === "ENDED" || s === "COMPLETED" || s === "MISSED";
}

export function normalizeSectionCode(value?: string | null): string {
  return String(value || "")
    .trim()
    .toUpperCase()
    .replace(/^SECTION\s+/i, "");
}

export function sectionMatches(section: { code?: string | null; name?: string | null }, target?: string | null): boolean {
  if (!target) return true;
  const t = normalizeSectionCode(target);
  return normalizeSectionCode(section.code) === t || normalizeSectionCode(section.name) === t;
}

export function formatIstShort(isoOrDate: Date | string): string {
  return new Date(isoOrDate).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function toSessionSummary(s: any): LabSessionSummary {
  return {
    id: s.id,
    title: s.title,
    weekNumber: s.weekNumber ?? null,
    status: String(s.status),
    scheduledStartAt: new Date(s.scheduledStartAt).toISOString(),
    scheduledEndAt: new Date(s.scheduledEndAt).toISOString(),
    endedAt: s.endedAt ? new Date(s.endedAt).toISOString() : null,
    subjectCode: String(s.subject?.code || "").toUpperCase(),
    sectionCode: String(s.section?.code || s.section?.name || "").toUpperCase(),
  };
}

/**
 * Emit a strictly SCOPED Socket.IO update to ONLY the assigned faculty and
 * affected students of this exact laboratory session. Never broadcasts globally.
 */
export async function emitLabSessionUpdated(
  scheduleId: string,
  event: "CREATED" | "STARTED" | "PAUSED" | "RESUMED" | "ENDED" | "CANCELLED" | "RESCHEDULED" | "UPDATED"
) {
  if (!accessIoRef) return;
  try {
    const schedule = await prisma.labSchedule.findUnique({
      where: { id: scheduleId },
      include: {
        subject: { select: { code: true, name: true } },
        section: { select: { code: true, name: true } },
        faculty: {
          select: {
            id: true,
            userId: true,
            employeeId: true,
            user: { select: { email: true } },
          },
        },
        labParticipants: {
          select: { student: { select: { userId: true } } },
        },
      },
    });
    if (!schedule) return;

    const subjectCode = String(schedule.subject?.code || "").toUpperCase();
    const sectionCode = normalizeSectionCode(schedule.section?.code || schedule.section?.name);

    // Collect affected users: assigned faculty + lab participants + matching active LabAllocation students
    const targetUserIds = new Set<string>();
    if (schedule.faculty?.userId) targetUserIds.add(schedule.faculty.userId);
    for (const p of schedule.labParticipants) {
      if (p.student?.userId) targetUserIds.add(p.student.userId);
    }

    const facultyOr: any[] = [];
    if (schedule.faculty?.user?.email) {
      facultyOr.push({ email: { equals: schedule.faculty.user.email, mode: "insensitive" } });
    }
    if (schedule.faculty?.employeeId) {
      facultyOr.push({ employeeId: { equals: schedule.faculty.employeeId, mode: "insensitive" } });
    }

    if (subjectCode && facultyOr.length > 0) {
      const allocs = await prisma.labAllocation.findMany({
        where: {
          isActive: true,
          faculty: { OR: facultyOr },
          subjectCode: { equals: subjectCode, mode: "insensitive" },
          ...(sectionCode ? { section: { equals: sectionCode, mode: "insensitive" } } : {}),
        },
        select: { student: { select: { registrationNumber: true } } },
      });
      const regNos = allocs.map((a) => a.student.registrationNumber).filter(Boolean);
      if (regNos.length > 0) {
        const users = await prisma.user.findMany({
          where: { registrationNumber: { in: regNos } },
          select: { id: true },
        });
        for (const u of users) targetUserIds.add(u.id);
      }
    }

    const payload = {
      event,
      labScheduleId: schedule.id,
      title: schedule.title,
      subjectCode,
      subjectName: schedule.subject?.name || subjectCode,
      sectionCode,
      groupName: schedule.groupName || null,
      weekNumber: schedule.weekNumber ?? null,
      status: String(schedule.status),
      isLocked: !isSessionActiveStatus(schedule.status),
      scheduledStartAt: schedule.scheduledStartAt.toISOString(),
      scheduledEndAt: schedule.scheduledEndAt.toISOString(),
      endedAt: schedule.endedAt ? schedule.endedAt.toISOString() : null,
      timestamp: new Date().toISOString(),
    };

    for (const uid of targetUserIds) {
      accessIoRef.to(`user:${uid}`).emit("lab:session:updated", payload);
    }
  } catch {
    // non-fatal socket notification failure
  }
}

/**
 * Resolve exact FacultyProfile ID from an active LabAllocation row.
 */
async function resolveFacultyProfileIdForAllocation(alloc: {
  facultyId?: string | null;
  faculty?: { email?: string | null; employeeId?: string | null } | null;
}): Promise<string | null> {
  const ors: any[] = [];
  if (alloc.faculty?.email) {
    ors.push({ user: { email: { equals: alloc.faculty.email, mode: "insensitive" } } });
  }
  if (alloc.faculty?.employeeId) {
    ors.push({ employeeId: { equals: alloc.faculty.employeeId, mode: "insensitive" } });
  }
  if (ors.length > 0) {
    const matched = await prisma.facultyProfile.findFirst({ where: { OR: ors }, select: { id: true } });
    if (matched) return matched.id;
  }
  if (alloc.facultyId) {
    const fm = await prisma.facultyMaster.findUnique({
      where: { id: alloc.facultyId },
      select: { email: true, employeeId: true },
    });
    const fmOrs: any[] = [];
    if (fm?.email) fmOrs.push({ user: { email: { equals: fm.email, mode: "insensitive" } } });
    if (fm?.employeeId) fmOrs.push({ employeeId: { equals: fm.employeeId, mode: "insensitive" } });
    if (fmOrs.length > 0) {
      const matched = await prisma.facultyProfile.findFirst({ where: { OR: fmOrs }, select: { id: true } });
      if (matched) return matched.id;
    }
  }
  return null;
}

/**
 * Compute authoritative lab session lock status for a student's allocated subject.
 * Strictly isolated to the student's own assigned faculty + subject + section.
 */
export async function getStudentLabAccessForAllocation(alloc: {
  subjectCode: string;
  section?: string | null;
  facultyId?: string | null;
  faculty?: { email?: string | null; employeeId?: string | null } | null;
}): Promise<StudentLabAccessState> {
  const subjectCode = String(alloc.subjectCode || "").toUpperCase();
  const now = new Date();
  const facProfileId = await resolveFacultyProfileIdForAllocation(alloc);

  if (!facProfileId) {
    return {
      subjectCode,
      accessStatus: "WAITING",
      statusLabel: "Waiting for Next Session",
      isLocked: true,
      lockReason: LAB_LOCK_MESSAGES.WAITING,
      activeSession: null,
      nextSession: null,
      latestSession: null,
    };
  }

  const sessions = await prisma.labSchedule.findMany({
    where: {
      facultyId: facProfileId,
      isSuperseded: false,
      subject: { code: { equals: subjectCode, mode: "insensitive" } },
    },
    include: {
      subject: { select: { code: true } },
      section: { select: { code: true, name: true } },
    },
    orderBy: [{ scheduledStartAt: "desc" }],
    take: 40,
  });

  const matching = sessions.filter((s) => sectionMatches(s.section, alloc.section));

  // Find active session within valid window (manually started ACTIVE/ONGOING with no endedAt, or FEEDBACK_OPEN within window)
  const active = matching.find((s) => {
    if (!isSessionActiveStatus(s.status)) return false;
    if (s.endedAt) return false;
    const closeLimit = s.feedbackClosesAt || s.scheduledEndAt;
    if (s.status === LabSessionStatus.FEEDBACK_OPEN && now < s.scheduledStartAt) return false;
    // Allow active session until closeLimit (or scheduledEndAt + 15m grace handled by feedbackClosesAt)
    return now <= closeLimit;
  });

  // Next upcoming scheduled session (in chronological order)
  const upcoming = matching
    .filter((s) => s.status === LabSessionStatus.SCHEDULED && s.scheduledEndAt > now)
    .sort((a, b) => a.scheduledStartAt.getTime() - b.scheduledStartAt.getTime())[0] || null;

  // Most recent non-future / actually ended session (prioritize endedAt over unstarted future cancelled rows)
  const pastOrCurrent = matching
    .filter((s) => s.endedAt != null || s.scheduledStartAt <= now || s.status !== LabSessionStatus.SCHEDULED)
    .sort((a, b) => {
      const aTime = a.endedAt
        ? a.endedAt.getTime()
        : a.scheduledStartAt <= now
        ? a.scheduledStartAt.getTime()
        : 0;
      const bTime = b.endedAt
        ? b.endedAt.getTime()
        : b.scheduledStartAt <= now
        ? b.scheduledStartAt.getTime()
        : 0;
      return bTime - aTime;
    })[0] || matching[0] || null;

  if (active) {
    return {
      subjectCode,
      accessStatus: "ACTIVE",
      statusLabel: "Active",
      isLocked: false,
      lockReason: null,
      activeSession: toSessionSummary(active),
      nextSession: upcoming ? toSessionSummary(upcoming) : null,
      latestSession: toSessionSummary(active),
    };
  }

  // Check if any matching session is explicitly PAUSED right now
  const paused = matching.find((s) => s.status === LabSessionStatus.PAUSED && s.scheduledEndAt > now);
  if (paused) {
    return {
      subjectCode,
      accessStatus: "PAUSED",
      statusLabel: "Paused",
      isLocked: true,
      lockReason: LAB_LOCK_MESSAGES.PAUSED,
      activeSession: null,
      nextSession: upcoming ? toSessionSummary(upcoming) : null,
      latestSession: toSessionSummary(paused),
    };
  }

  const nextSummary = upcoming ? toSessionSummary(upcoming) : null;
  const latestSummary = pastOrCurrent ? toSessionSummary(pastOrCurrent) : null;

  if (pastOrCurrent && isSessionEndedStatus(pastOrCurrent.status)) {
    const extra = nextSummary ? ` Next scheduled session: ${formatIstShort(nextSummary.scheduledStartAt)} IST.` : "";
    return {
      subjectCode,
      accessStatus: "ENDED",
      statusLabel: "Session Ended",
      isLocked: true,
      lockReason: `${LAB_LOCK_MESSAGES.ENDED}${extra}`,
      activeSession: null,
      nextSession: nextSummary,
      latestSession: latestSummary,
    };
  }

  if (pastOrCurrent && pastOrCurrent.status === LabSessionStatus.CANCELLED) {
    const extra = nextSummary ? ` Next scheduled session: ${formatIstShort(nextSummary.scheduledStartAt)} IST.` : "";
    return {
      subjectCode,
      accessStatus: "CANCELLED",
      statusLabel: "Cancelled",
      isLocked: true,
      lockReason: `${LAB_LOCK_MESSAGES.CANCELLED}${extra}`,
      activeSession: null,
      nextSession: nextSummary,
      latestSession: latestSummary,
    };
  }

  if (nextSummary) {
    return {
      subjectCode,
      accessStatus: "SCHEDULED",
      statusLabel: "Scheduled",
      isLocked: true,
      lockReason: `${LAB_LOCK_MESSAGES.SCHEDULED} Scheduled: ${formatIstShort(nextSummary.scheduledStartAt)} IST.`,
      activeSession: null,
      nextSession: nextSummary,
      latestSession: latestSummary,
    };
  }

  return {
    subjectCode,
    accessStatus: "WAITING",
    statusLabel: "Waiting for Next Session",
    isLocked: true,
    lockReason: LAB_LOCK_MESSAGES.WAITING,
    activeSession: null,
    nextSession: null,
    latestSession: latestSummary,
  };
}

export async function getStudentLabAccessMap(
  userId: string
): Promise<Record<string, StudentLabAccessState>> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { registrationNumber: true },
  });
  if (!user?.registrationNumber) return {};

  const master = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber },
    include: {
      allocations: {
        where: { isActive: true },
        include: { faculty: { select: { email: true, employeeId: true } } },
      },
    },
  });
  if (!master?.allocations?.length) return {};

  const entries = await Promise.all(
    master.allocations.map(async (alloc) => [
      alloc.subjectCode.toUpperCase(),
      await getStudentLabAccessForAllocation(alloc),
    ] as const)
  );
  return Object.fromEntries(entries);
}

/**
 * Backend security gate enforced on official laboratory execution & submission endpoints.
 * NEVER blocks standalone compiler, practice problems, contributed questions, DSA, contests, or battles.
 */
export async function assertStudentLabProgramAccess(params: {
  userId: string;
  problemId?: string | null;
  subjectCode?: string | null;
  isLabContext?: boolean;
  battleId?: string | null;
  contestId?: string | null;
}): Promise<{
  isOfficialLab: boolean;
  locked: boolean;
  subjectCode: string | null;
  activeSessionId: string | null;
  access: StudentLabAccessState | null;
}> {
  // Never restrict standalone compiler, battles, or contests
  if (params.battleId || params.contestId) {
    return { isOfficialLab: false, locked: false, subjectCode: null, activeSessionId: null, access: null };
  }
  if (!params.problemId && !params.isLabContext) {
    return { isOfficialLab: false, locked: false, subjectCode: null, activeSessionId: null, access: null };
  }

  // Determine whether problemId belongs to an official laboratory assignment
  let resolvedSubjectCode: string | null = params.subjectCode
    ? params.subjectCode.trim().toUpperCase()
    : null;
  let isOfficialLab = Boolean(params.isLabContext && resolvedSubjectCode && OFFICIAL_LAB_SUBJECT_CODES.has(resolvedSubjectCode));

  if (params.problemId) {
    const [questionRow, labQuestionCount] = await Promise.all([
      prisma.question.findUnique({
        where: { id: params.problemId },
        select: {
          id: true,
          source: true,
          subjectId: true,
          subject: { select: { code: true } },
        },
      }),
      prisma.labQuestion.count({ where: { questionId: params.problemId } }),
    ]);

    if (!questionRow) {
      // Practice Problem (model Problem) or unknown ID -> never lock under lab session rules!
      return { isOfficialLab: false, locked: false, subjectCode: null, activeSessionId: null, access: null };
    }

    const qSubjCode = questionRow.subject?.code?.toUpperCase() || null;

    if (labQuestionCount > 0) {
      isOfficialLab = true;
      resolvedSubjectCode = qSubjCode || resolvedSubjectCode;
    } else if (qSubjCode && OFFICIAL_LAB_SUBJECT_CODES.has(qSubjCode)) {
      isOfficialLab = true;
      resolvedSubjectCode = qSubjCode;
    } else if (!params.isLabContext) {
      return { isOfficialLab: false, locked: false, subjectCode: null, activeSessionId: null, access: null };
    }
  }

  if (!isOfficialLab || !resolvedSubjectCode) {
    return { isOfficialLab: false, locked: false, subjectCode: null, activeSessionId: null, access: null };
  }

  // Verify student identity & active laboratory allocation
  const user = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { registrationNumber: true },
  });
  if (!user?.registrationNumber) {
    throw new ApiError("Access denied: Student academic record not found.", 403);
  }

  const master = await prisma.studentMaster.findUnique({
    where: { registrationNumber: user.registrationNumber },
    include: {
      allocations: {
        where: {
          isActive: true,
          subjectCode: { equals: resolvedSubjectCode, mode: "insensitive" },
        },
        include: { faculty: { select: { email: true, employeeId: true } } },
      },
    },
  });

  const alloc = master?.allocations?.[0];
  if (!alloc) {
    throw new ApiError(
      `Access denied: You are not allocated to ${resolvedSubjectCode} laboratory.`,
      403
    );
  }

  // If this faculty/section uses session-scoped LabQuestion assignments, verify published status
  const facProfileId = await resolveFacultyProfileIdForAllocation(alloc);
  if (params.problemId && facProfileId) {
    const anyFacultyLabQuestions = await prisma.labQuestion.count({
      where: {
        labSchedule: {
          facultyId: facProfileId,
          isSuperseded: false,
          subject: { code: { equals: resolvedSubjectCode, mode: "insensitive" } },
        },
      },
    });
    if (anyFacultyLabQuestions > 0) {
      const assignedPublished = await prisma.labQuestion.findFirst({
        where: {
          questionId: params.problemId,
          isPublished: true,
          labSchedule: {
            facultyId: facProfileId,
            isSuperseded: false,
            subject: { code: { equals: resolvedSubjectCode, mode: "insensitive" } },
          },
        },
        select: { id: true },
      });
      if (!assignedPublished) {
        throw new ApiError(LAB_LOCK_MESSAGES.UNPUBLISHED, 403);
      }
    }
  }

  const access = await getStudentLabAccessForAllocation(alloc);
  if (access.isLocked || !access.activeSession) {
    throw new ApiError(access.lockReason || LAB_LOCK_MESSAGES.WAITING, 403);
  }

  return {
    isOfficialLab: true,
    locked: false,
    subjectCode: resolvedSubjectCode,
    activeSessionId: access.activeSession.id,
    access,
  };
}
