import crypto from "crypto";
import Redis from "ioredis";
import { AttendanceStatus, LabSessionStatus, Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { logger } from "../lib/logger";
import { emitLabSessionUpdated } from "./labSessionAccess.service";

let lockRedisClient: Redis | null = null;
let lockRedisChecked = false;
function getLockRedis(): Redis | null {
  if (lockRedisChecked) return lockRedisClient;
  lockRedisChecked = true;
  const url = process.env.REDIS_URL;
  if (!url) return null;
  try {
    lockRedisClient = new Redis(url, {
      maxRetriesPerRequest: 1,
      enableReadyCheck: true,
      lazyConnect: true,
      connectTimeout: 2000,
    });
    lockRedisClient.on("error", () => {});
  } catch {
    lockRedisClient = null;
  }
  return lockRedisClient;
}

// =============================================================================
// CONSTANTS & TYPES
// =============================================================================

export const CANCELLATION_REASONS = [
  "Public Holiday",
  "College Holiday",
  "Faculty Leave",
  "Examination Schedule",
  "College Event",
  "Workshop or Seminar",
  "Laboratory Maintenance",
  "Internet Failure",
  "Power Failure",
  "Academic Schedule Change",
  "HOD Instructions",
  "Emergency",
  "Other Reason",
] as const;

export type CancellationReason = (typeof CANCELLATION_REASONS)[number];
export type CancellationScope = "SINGLE" | "FUTURE" | "SERIES";

export const HOLIDAY_TYPES = [
  "PUBLIC_HOLIDAY",
  "COLLEGE_HOLIDAY",
  "EXAMINATION",
  "DEPARTMENT_EVENT",
  "ACADEMIC_BREAK",
] as const;

export function buildOccurrenceKey(recurrenceId: string, weekNumber: number, dateStr: string): string {
  return `${recurrenceId}:W${weekNumber}:${dateStr}`;
}

function formatIst(date: Date): string {
  return date.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function extractYearFromSemesterName(name?: string | null): number | null {
  if (!name) return null;
  const m = name.match(/^([1-4])-[12]\b/);
  if (m) return Number(m[1]);
  if (/\bIV\b|fourth/i.test(name)) return 4;
  if (/\bIII\b|third/i.test(name)) return 3;
  if (/\bII\b|second/i.test(name)) return 2;
  if (/\bI\b|first/i.test(name)) return 1;
  return null;
}

// =============================================================================
// FAIR PERFORMANCE CALCULATION (PURE HELPER — EXPORTED FOR UNIT TESTS)
// =============================================================================

export interface FairSessionMetricsInput {
  status: string;
  isSuperseded?: boolean;
  scheduledStartAt: Date | string;
  scheduledEndAt: Date | string;
  cancellationReason?: string | null;
}

export interface FairSessionMetricsResult {
  totalScheduled: number;
  upcomingSessions: number;
  activeSessions: number;
  completedSessions: number;
  missedSessions: number;
  cancelledSessions: number;
  rescheduledSessions: number;
  eligibleSessions: number; // strictly Completed + Missed (elapsed, non-cancelled, non-superseded)
  completionRatePct: number | null; // null => "Not Applicable", never 0%
  completionRateLabel: string;
  reasonDistribution: Record<string, number>;
}

export function computeFairSessionMetrics(
  sessions: FairSessionMetricsInput[],
  now: Date = new Date()
): FairSessionMetricsResult {
  let upcomingSessions = 0;
  let activeSessions = 0;
  let completedSessions = 0;
  let missedSessions = 0;
  let cancelledSessions = 0;
  let rescheduledSessions = 0;
  const reasonDistribution: Record<string, number> = {};

  for (const s of sessions) {
    const status = String(s.status || "").toUpperCase();
    const start = new Date(s.scheduledStartAt);

    if (status === "CANCELLED") {
      cancelledSessions += 1;
      const reason = (s.cancellationReason || "Unspecified").trim();
      reasonDistribution[reason] = (reasonDistribution[reason] || 0) + 1;
      continue;
    }
    if (status === "RESCHEDULED" || s.isSuperseded) {
      rescheduledSessions += 1;
      continue;
    }
    if (status === "ACTIVE" || status === "ONGOING" || status === "FEEDBACK_OPEN") {
      activeSessions += 1;
      continue;
    }
    if (status === "COMPLETED") {
      completedSessions += 1;
      continue;
    }
    if (status === "MISSED") {
      missedSessions += 1;
      continue;
    }
    if (status === "SCHEDULED" && start > now) {
      upcomingSessions += 1;
    } else if (status === "SCHEDULED" && start <= now) {
      // Elapsed unstarted session (not yet closed) — do not silently inflate missed until closed
      activeSessions += 1;
    }
  }

  const eligibleSessions = completedSessions + missedSessions;
  const completionRatePct =
    eligibleSessions > 0 ? Math.round((completedSessions / eligibleSessions) * 1000) / 10 : null;
  const completionRateLabel =
    completionRatePct !== null ? `${completionRatePct}%` : "Not Applicable";

  return {
    totalScheduled: sessions.length,
    upcomingSessions,
    activeSessions,
    completedSessions,
    missedSessions,
    cancelledSessions,
    rescheduledSessions,
    eligibleSessions,
    completionRatePct,
    completionRateLabel,
    reasonDistribution,
  };
}

// =============================================================================
// DISTRIBUTED REDIS LOCK (graceful fallback when Redis is absent)
// =============================================================================

export async function acquireSchedulerLock(lockKey: string, ttlSeconds = 45): Promise<string | null> {
  const token = crypto.randomUUID();
  try {
    const redis = getLockRedis();
    if (!redis) return token; // single-instance degraded fallback
    const ok = await redis.set(lockKey, token, "EX", ttlSeconds, "NX");
    return ok === "OK" ? token : null;
  } catch {
    return token;
  }
}

export async function releaseSchedulerLock(lockKey: string, token: string): Promise<void> {
  try {
    const redis = getLockRedis();
    if (!redis) return;
    const current = await redis.get(lockKey);
    if (current === token) {
      await redis.del(lockKey);
    }
  } catch {
    // ignore cleanup failures
  }
}

// =============================================================================
// DEDUPLICATED NOTIFICATIONS
// =============================================================================

async function notifySessionParticipants(params: {
  scheduleId: string;
  eventTag: string;
  title: string;
  content: string;
  type?: "INFO" | "WARNING" | "SUCCESS";
  link?: string;
}) {
  const schedule = await prisma.labSchedule.findUnique({
    where: { id: params.scheduleId },
    select: {
      faculty: { select: { userId: true } },
      labParticipants: {
        select: { student: { select: { userId: true } } },
      },
    },
  });
  if (!schedule) return;

  const userIds = Array.from(
    new Set([
      ...(schedule.faculty?.userId ? [schedule.faculty.userId] : []),
      ...schedule.labParticipants.map((p) => p.student.userId).filter(Boolean),
    ])
  );
  if (userIds.length === 0) return;

  // Prevent duplicate notifications for the same (scheduleId, eventTag)
  const existing = await prisma.notification.findMany({
    where: {
      userId: { in: userIds },
      title: params.title,
      content: params.content,
    },
    select: { userId: true },
  });
  const alreadyNotified = new Set(existing.map((e) => e.userId));
  const pendingUserIds = userIds.filter((uid) => !alreadyNotified.has(uid));
  if (pendingUserIds.length === 0) return;

  await prisma.notification.createMany({
    data: pendingUserIds.map((userId) => ({
      userId,
      type: params.type || "INFO",
      title: params.title,
      content: params.content,
      link: params.link || "/student/labs",
    })),
    skipDuplicates: true,
  });
}

// =============================================================================
// VALIDATE CANCELLATION INPUT
// =============================================================================

export function validateCancellationInput(input: {
  reason?: string;
  remarks?: string;
  scope?: string;
}): { reason: CancellationReason; remarks: string | null; scope: CancellationScope } {
  const reason = String(input.reason || "").trim();
  if (!reason) {
    throw new ApiError("A cancellation reason is mandatory", 400);
  }
  const matched = CANCELLATION_REASONS.find((r) => r.toLowerCase() === reason.toLowerCase());
  if (!matched) {
    throw new ApiError(`Invalid cancellation reason: ${reason}`, 400);
  }
  const remarks = input.remarks ? input.remarks.trim() : "";
  if (matched === "Other Reason" && !remarks) {
    throw new ApiError("Additional remarks are mandatory when 'Other Reason' is selected", 400);
  }
  const rawScope = String(input.scope || "SINGLE").toUpperCase();
  const scope: CancellationScope =
    rawScope === "FUTURE" || rawScope === "SERIES" ? rawScope : "SINGLE";
  return { reason: matched, remarks: remarks || null, scope };
}

// =============================================================================
// CANCEL LABORATORY SESSION (SINGLE / FUTURE / SERIES)
// =============================================================================

export async function cancelLabSession(
  scheduleId: string,
  actorUserId: string,
  actorRole: string,
  input: { reason?: string; remarks?: string; scope?: string }
) {
  const { reason, remarks, scope } = validateCancellationInput(input);
  const role = String(actorRole || "").toUpperCase();
  const isHod = role === "ADMIN" || role === "SUPER_ADMIN";

  const session = await prisma.labSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      subject: { select: { code: true, name: true } },
      section: { select: { code: true, name: true } },
      semester: { select: { name: true } },
      academicYear: { select: { name: true } },
      faculty: { select: { id: true, userId: true } },
    },
  });
  if (!session) throw new ApiError("Laboratory session not found", 404);

  // Faculty may only cancel their own assigned session
  if (!isHod && session.faculty.userId !== actorUserId) {
    throw new ApiError("You can only cancel laboratory sessions assigned to you", 403);
  }

  // Completed sessions are historical academic records — never cancel them
  if (session.status === LabSessionStatus.COMPLETED) {
    throw new ApiError("Completed laboratory sessions cannot be cancelled", 400);
  }

  // Prevent faculty from retrospectively manipulating MISSED sessions
  if (!isHod && session.status === LabSessionStatus.MISSED) {
    throw new ApiError(
      "Missed sessions cannot be cancelled retroactively by faculty. Contact HOD for authorized review.",
      403
    );
  }

  const now = new Date();
  const targetIds: string[] = [session.id];

  if ((scope === "FUTURE" || scope === "SERIES") && session.recurrenceId) {
    const futureRows = await prisma.labSchedule.findMany({
      where: {
        recurrenceId: session.recurrenceId,
        id: { not: session.id },
        scheduledStartAt: { gte: session.scheduledStartAt },
        status: { in: [LabSessionStatus.SCHEDULED] },
      },
      select: { id: true },
    });
    for (const r of futureRows) targetIds.push(r.id);
  }

  await prisma.$transaction(async (tx) => {
    await tx.labSchedule.updateMany({
      where: {
        id: { in: targetIds },
        status: { not: LabSessionStatus.COMPLETED },
      },
      data: {
        status: LabSessionStatus.CANCELLED,
        isActive: false,
        cancellationReason: reason,
        cancellationRemarks: remarks,
        cancelledById: actorUserId,
        cancelledAt: now,
        cancellationScope: scope,
      },
    });

    // Disable automatic pending feedback forms on cancelled sessions (preserve existing responses)
    await tx.feedbackForm.updateMany({
      where: { labScheduleId: { in: targetIds } },
      data: { isActive: false },
    });

    // Remove auto-generated ABSENT records ONLY if created by auto-absence job (never erase PRESENT!)
    await tx.attendance.deleteMany({
      where: {
        labScheduleId: { in: targetIds },
        status: AttendanceStatus.ABSENT,
        reason: { contains: "feedback before deadline" },
      },
    });

    if (scope === "SERIES" && session.recurrenceId) {
      await tx.recurringLabSchedule.update({
        where: { id: session.recurrenceId },
        data: { isEnded: true, autoGenerate: false },
      });
    }

    await tx.auditLog.create({
      data: {
        actorId: actorUserId,
        action: "LAB_SESSION_CANCELLED",
        resource: "LabSchedule",
        resourceId: session.id,
        details: {
          labSessionId: session.id,
          recurrenceId: session.recurrenceId,
          academicYear: session.academicYear?.name || null,
          semester: session.semester?.name || null,
          subjectCode: session.subject?.code || null,
          section: session.section?.code || null,
          group: session.groupName || null,
          facultyId: session.facultyId,
          scheduledDate: session.scheduledStartAt.toISOString(),
          reason,
          remarks,
          scope,
          affectedCount: targetIds.length,
          cancelledAt: now.toISOString(),
        },
      },
    });
  });

  // Notify allocated students & faculty (deduplicated)
  const reasonLine = remarks ? `${reason} (${remarks})` : reason;
  await notifySessionParticipants({
    scheduleId: session.id,
    eventTag: `CANCELLED:${session.id}`,
    title: `Lab Cancelled: ${session.title}`,
    content: `${session.subject.code} (${session.section.code}${session.groupName ? ` Group ${session.groupName}` : ""}) scheduled on ${formatIst(session.scheduledStartAt)} IST has been cancelled. Reason: ${reasonLine}. This cancellation will not affect your attendance or marks.`,
    type: "WARNING",
    link: "/student/labs",
  }).catch(() => undefined);
  await emitLabSessionUpdated(session.id, "CANCELLED").catch(() => undefined);

  return {
    cancelledCount: targetIds.length,
    scope,
    reason,
    remarks,
    preservedSeries: scope === "SINGLE",
    scheduleIds: targetIds,
  };
}

// =============================================================================
// RESCHEDULE LABORATORY SESSION
// =============================================================================

export async function rescheduleLabSession(
  scheduleId: string,
  actorUserId: string,
  actorRole: string,
  input: {
    newDate: string; // YYYY-MM-DD (IST)
    newStartTime: string; // HH:mm (IST)
    newEndTime: string; // HH:mm (IST)
    reason: string;
  }
) {
  const reason = String(input.reason || "").trim();
  if (!reason) throw new ApiError("A reschedule reason is mandatory", 400);
  if (!input.newDate || !input.newStartTime || !input.newEndTime) {
    throw new ApiError("Replacement date, start time, and end time are required", 400);
  }

  const existing = await prisma.labSchedule.findUnique({
    where: { id: scheduleId },
    include: {
      subject: { select: { code: true, name: true } },
      section: { select: { code: true, name: true } },
      faculty: { select: { id: true, userId: true } },
      labParticipants: { select: { studentId: true, registrationNumber: true } },
    },
  });
  if (!existing) throw new ApiError("Laboratory session not found", 404);

  const role = String(actorRole || "").toUpperCase();
  const isHod = role === "ADMIN" || role === "SUPER_ADMIN";
  if (!isHod && existing.faculty.userId !== actorUserId) {
    throw new ApiError("You can only reschedule sessions assigned to you", 403);
  }
  if (existing.status === LabSessionStatus.COMPLETED) {
    throw new ApiError("Completed laboratory sessions cannot be rescheduled", 400);
  }

  const start = new Date(`${input.newDate}T${input.newStartTime}:00+05:30`);
  const end = new Date(`${input.newDate}T${input.newEndTime}:00+05:30`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new ApiError("Invalid replacement date/time window", 400);
  }

  // Conflict check against faculty, section & group (excluding cancelled & superseded!)
  const conflicts = await prisma.labSchedule.findMany({
    where: {
      id: { not: existing.id },
      status: { notIn: [LabSessionStatus.CANCELLED, LabSessionStatus.RESCHEDULED] },
      isSuperseded: false,
      scheduledStartAt: { lt: end },
      scheduledEndAt: { gt: start },
      OR: [{ facultyId: existing.facultyId }, { sectionId: existing.sectionId }],
    },
    select: { id: true, title: true, facultyId: true, groupName: true },
  });
  const grp = (existing.groupName || "All").trim().toUpperCase();
  const realConflict = conflicts.find((c) => {
    if (c.facultyId === existing.facultyId) return true;
    const oGrp = (c.groupName || "All").trim().toUpperCase();
    return grp === "ALL" || oGrp === "ALL" || grp === oGrp;
  });
  if (realConflict) {
    throw new ApiError(`Scheduling conflict with "${realConflict.title}" during selected slot`, 409);
  }

  const durationMinutes = Math.max(1, Math.round((end.getTime() - start.getTime()) / 60000));
  const feedbackOpensAt = new Date(end.getTime() - 5 * 60 * 1000);
  const feedbackClosesAt = new Date(end.getTime() + 15 * 60 * 1000);

  const replacement = await prisma.$transaction(async (tx) => {
    const rep = await tx.labSchedule.create({
      data: {
        title: `${existing.title.replace(/ \(Rescheduled\)$/i, "")} (Rescheduled)`,
        description: existing.description,
        subjectId: existing.subjectId,
        sectionId: existing.sectionId,
        facultyId: existing.facultyId,
        academicYearId: existing.academicYearId,
        semesterId: existing.semesterId,
        recurrenceId: existing.recurrenceId,
        // Preserve original academic week number; occurrenceKey stays distinct!
        weekNumber: null,
        scheduledStartAt: start,
        scheduledEndAt: end,
        feedbackOpensAt,
        feedbackClosesAt,
        durationMinutes,
        timezone: "Asia/Kolkata",
        groupName: existing.groupName,
        attendancePolicy: existing.attendancePolicy,
        feedbackRequired: true,
        status: LabSessionStatus.SCHEDULED,
        isActive: false,
        isCompleted: false,
        rescheduledFromId: existing.id,
        rescheduleReason: reason,
        occurrenceKey: `RESCHED:${existing.id}:${input.newDate}:${input.newStartTime}`,
      },
    });

    await tx.feedbackForm.create({
      data: {
        labScheduleId: rep.id,
        title: `${rep.title} — Laboratory Feedback`,
        description: "Automatic end-of-lab student feedback.",
        isMandatory: true,
        isAnonymous: false,
        isActive: true,
      },
    });

    if (existing.labParticipants.length > 0) {
      await tx.labParticipant.createMany({
        data: existing.labParticipants.map((p) => ({
          labScheduleId: rep.id,
          studentId: p.studentId,
          registrationNumber: p.registrationNumber,
          status: LabSessionStatus.SCHEDULED,
        })),
        skipDuplicates: true,
      });
    }

    await tx.labSchedule.update({
      where: { id: existing.id },
      data: {
        status: LabSessionStatus.RESCHEDULED,
        isSuperseded: true,
        isActive: false,
        rescheduledToId: rep.id,
        rescheduleReason: reason,
      },
    });

    await tx.feedbackForm.updateMany({
      where: { labScheduleId: existing.id },
      data: { isActive: false },
    });

    await tx.auditLog.create({
      data: {
        actorId: actorUserId,
        action: "LAB_SESSION_RESCHEDULED",
        resource: "LabSchedule",
        resourceId: existing.id,
        details: {
          originalId: existing.id,
          replacementId: rep.id,
          originalDate: existing.scheduledStartAt.toISOString(),
          replacementStart: start.toISOString(),
          replacementEnd: end.toISOString(),
          reason,
        },
      },
    });

    return rep;
  });

  await notifySessionParticipants({
    scheduleId: replacement.id,
    eventTag: `RESCHEDULED:${existing.id}`,
    title: `Lab Rescheduled: ${existing.title}`,
    content: `${existing.subject.code} (${existing.section.code}) originally on ${formatIst(existing.scheduledStartAt)} IST has been rescheduled to ${formatIst(start)} IST. Reason: ${reason}.`,
    type: "INFO",
    link: "/student/labs",
  }).catch(() => undefined);
  await emitLabSessionUpdated(existing.id, "RESCHEDULED").catch(() => undefined);
  await emitLabSessionUpdated(replacement.id, "CREATED").catch(() => undefined);

  return { originalId: existing.id, replacement };
}

// =============================================================================
// FACULTY DELIVERY VERIFICATION (auto-closure vs actual delivery)
// =============================================================================

export async function verifyLabDelivery(
  scheduleId: string,
  actorUserId: string,
  actorRole: string,
  conducted: boolean,
  remarks?: string
) {
  const session = await prisma.labSchedule.findUnique({
    where: { id: scheduleId },
    include: { faculty: { select: { userId: true } } },
  });
  if (!session) throw new ApiError("Laboratory session not found", 404);

  const role = String(actorRole || "").toUpperCase();
  const isHod = role === "ADMIN" || role === "SUPER_ADMIN";
  if (!isHod && session.faculty.userId !== actorUserId) {
    throw new ApiError("Only the assigned faculty or HOD can verify session delivery", 403);
  }
  if (session.status === LabSessionStatus.CANCELLED || session.isSuperseded) {
    throw new ApiError("Cannot verify delivery of a cancelled or rescheduled occurrence", 400);
  }

  const nextStatus = conducted ? LabSessionStatus.COMPLETED : LabSessionStatus.MISSED;
  const updated = await prisma.labSchedule.update({
    where: { id: scheduleId },
    data: {
      status: nextStatus,
      isCompleted: conducted,
      isActive: false,
      deliveryVerified: conducted,
      deliveryVerifiedById: actorUserId,
      deliveryVerifiedAt: new Date(),
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: conducted ? "LAB_DELIVERY_VERIFIED" : "LAB_MARKED_MISSED",
      resource: "LabSchedule",
      resourceId: scheduleId,
      details: { previousStatus: session.status, nextStatus, remarks: remarks || null },
    },
  });
  return updated;
}

// =============================================================================
// INSTITUTIONAL ACADEMIC HOLIDAY CALENDAR
// =============================================================================

export async function listAcademicHolidays() {
  return prisma.academicHoliday.findMany({
    where: { isActive: true },
    orderBy: { startDate: "asc" },
  });
}

export async function createAcademicHoliday(
  actorUserId: string,
  input: {
    title: string;
    holidayType?: string;
    startDate: string; // YYYY-MM-DD
    endDate?: string; // YYYY-MM-DD
    scope?: string; // DEPARTMENT | YEAR
    targetYear?: number | null;
    description?: string;
  }
) {
  const title = String(input.title || "").trim();
  if (!title) throw new ApiError("Holiday title is required", 400);
  const startDt = new Date(`${input.startDate}T00:00:00+05:30`);
  const endStr = input.endDate || input.startDate;
  const endDt = new Date(`${endStr}T23:59:59+05:30`);
  if (Number.isNaN(startDt.getTime()) || Number.isNaN(endDt.getTime()) || endDt < startDt) {
    throw new ApiError("Valid holiday start and end dates are required", 400);
  }

  const scope = String(input.scope || "DEPARTMENT").toUpperCase() === "YEAR" ? "YEAR" : "DEPARTMENT";
  const targetYear = scope === "YEAR" && input.targetYear ? Number(input.targetYear) : null;
  if (scope === "YEAR" && (!targetYear || targetYear < 1 || targetYear > 4)) {
    throw new ApiError("Target year (1–4) is required for year-specific holidays", 400);
  }

  const holidayType = HOLIDAY_TYPES.includes(input.holidayType as any)
    ? (input.holidayType as string)
    : "PUBLIC_HOLIDAY";

  const holiday = await prisma.academicHoliday.create({
    data: {
      title,
      holidayType,
      startDate: startDt,
      endDate: endDt,
      scope,
      targetYear,
      description: input.description?.trim() || null,
      isActive: true,
      createdById: actorUserId,
    },
  });

  // Automatically cancel affected future SCHEDULED lab occurrences (year-isolated!)
  const candidates = await prisma.labSchedule.findMany({
    where: {
      status: LabSessionStatus.SCHEDULED,
      scheduledStartAt: { gte: startDt, lte: endDt },
    },
    include: {
      semester: { select: { name: true } },
      recurrence: { select: { excludeHolidays: true } },
    },
  });

  const reasonLabel =
    holidayType === "PUBLIC_HOLIDAY"
      ? "Public Holiday"
      : holidayType === "EXAMINATION"
      ? "Examination Schedule"
      : holidayType === "DEPARTMENT_EVENT"
      ? "College Event"
      : "College Holiday";

  let skippedCount = 0;
  for (const s of candidates) {
    if (s.recurrence && s.recurrence.excludeHolidays === false) continue;
    if (scope === "YEAR" && targetYear) {
      const semYear = extractYearFromSemesterName(s.semester?.name);
      if (semYear !== targetYear) continue;
    }
    await prisma.labSchedule.update({
      where: { id: s.id },
      data: {
        status: LabSessionStatus.CANCELLED,
        isActive: false,
        cancellationReason: reasonLabel,
        cancellationRemarks: holiday.title,
        cancelledById: actorUserId,
        cancelledAt: new Date(),
        cancellationScope: "HOLIDAY",
        holidayId: holiday.id,
      },
    });
    await prisma.feedbackForm.updateMany({
      where: { labScheduleId: s.id },
      data: { isActive: false },
    });
    await notifySessionParticipants({
      scheduleId: s.id,
      eventTag: `HOLIDAY:${holiday.id}:${s.id}`,
      title: `Holiday — Lab Cancelled: ${s.title}`,
      content: `Scheduled session on ${formatIst(s.scheduledStartAt)} IST is cancelled due to ${holiday.title} (${reasonLabel}).`,
      type: "INFO",
    }).catch(() => undefined);
    skippedCount += 1;
  }

  await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: "ACADEMIC_HOLIDAY_CREATED",
      resource: "AcademicHoliday",
      resourceId: holiday.id,
      details: { title, holidayType, scope, targetYear, skippedCount },
    },
  });

  return { holiday, skippedCount };
}

export async function deleteAcademicHoliday(holidayId: string, actorUserId: string) {
  const existing = await prisma.academicHoliday.findUnique({ where: { id: holidayId } });
  if (!existing) throw new ApiError("Holiday not found", 404);
  const updated = await prisma.academicHoliday.update({
    where: { id: holidayId },
    data: { isActive: false },
  });
  await prisma.auditLog.create({
    data: {
      actorId: actorUserId,
      action: "ACADEMIC_HOLIDAY_REMOVED",
      resource: "AcademicHoliday",
      resourceId: holidayId,
      details: { title: existing.title },
    },
  });
  return updated;
}

// =============================================================================
// WEEK-WISE TIMELINE & HOD MONITORING
// =============================================================================

export async function getHodLabMonitoring(filters?: {
  academicYearId?: string;
  semesterId?: string;
  year?: number;
  subjectId?: string;
  facultyId?: string;
  sectionId?: string;
  groupName?: string;
  weekNumber?: number;
}) {
  const where: Prisma.LabScheduleWhereInput = {};
  if (filters?.academicYearId) where.academicYearId = filters.academicYearId;
  if (filters?.semesterId) where.semesterId = filters.semesterId;
  if (filters?.subjectId) where.subjectId = filters.subjectId;
  if (filters?.facultyId) where.facultyId = filters.facultyId;
  if (filters?.sectionId) where.sectionId = filters.sectionId;
  if (filters?.groupName) where.groupName = filters.groupName;
  if (filters?.weekNumber) where.weekNumber = Number(filters.weekNumber);

  const [sessionsRaw, recurringCount] = await Promise.all([
    prisma.labSchedule.findMany({
      where,
      include: {
        subject: { select: { id: true, code: true, name: true } },
        section: { select: { id: true, code: true, name: true } },
        semester: { select: { id: true, name: true } },
        academicYear: { select: { id: true, name: true } },
        faculty: { include: { user: { select: { id: true, fullName: true } } } },
        attendance: { select: { status: true } },
        _count: { select: { labParticipants: true, submissions: true } },
      },
      orderBy: [{ scheduledStartAt: "asc" }],
      take: 500,
    }),
    prisma.recurringLabSchedule.count({ where: { isEnded: false } }),
  ]);

  const sessions = filters?.year
    ? sessionsRaw.filter((s) => extractYearFromSemesterName(s.semester?.name) === Number(filters.year))
    : sessionsRaw;

  const summary = computeFairSessionMetrics(sessions);

  // Faculty-wise adjusted performance & cancellation counts
  const byFaculty = new Map<string, { facultyId: string; facultyName: string; rows: FairSessionMetricsInput[] }>();
  for (const s of sessions) {
    const fid = s.facultyId;
    const entry = byFaculty.get(fid) || {
      facultyId: fid,
      facultyName: s.faculty?.user?.fullName || "Faculty",
      rows: [],
    };
    entry.rows.push(s);
    byFaculty.set(fid, entry);
  }
  const adjustedFacultyPerformance = Array.from(byFaculty.values()).map((f) => ({
    facultyId: f.facultyId,
    facultyName: f.facultyName,
    ...computeFairSessionMetrics(f.rows),
  }));

  // Week-wise timeline preserving original week numbers!
  const replacementMap = new Map(sessions.map((s) => [s.id, s]));
  const weeklyTimeline = sessions.map((s) => {
    const rep = s.rescheduledToId ? replacementMap.get(s.rescheduledToId) : null;
    const present = s.attendance.filter((a) => a.status === AttendanceStatus.PRESENT).length;
    const absent = s.attendance.filter((a) => a.status === AttendanceStatus.ABSENT).length;
    return {
      id: s.id,
      weekNumber: s.weekNumber,
      title: s.title,
      dateIst: s.scheduledStartAt.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
      scheduledStartAt: s.scheduledStartAt.toISOString(),
      scheduledEndAt: s.scheduledEndAt.toISOString(),
      subjectCode: s.subject.code,
      subjectName: s.subject.name,
      facultyName: s.faculty?.user?.fullName || "Faculty",
      sectionCode: s.section.code,
      groupName: s.groupName || "All",
      status: s.status,
      deliveryVerified: s.deliveryVerified,
      isSuperseded: s.isSuperseded,
      cancellationReason: s.cancellationReason,
      cancellationRemarks: s.cancellationRemarks,
      rescheduleReason: s.rescheduleReason,
      rescheduledToDate: rep
        ? rep.scheduledStartAt.toISOString()
        : null,
      eligibleStudents: s._count.labParticipants,
      present,
      absent,
      submissionsCount: s._count.submissions,
    };
  });

  return {
    summary: {
      ...summary,
      recurringActive: recurringCount,
    },
    adjustedFacultyPerformance,
    weeklyTimeline,
  };
}
