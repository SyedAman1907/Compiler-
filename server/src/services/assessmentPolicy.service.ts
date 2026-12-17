import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export type AssessmentMode = "PRACTICE" | "LAB" | "CONTEST";

export interface AssessmentPolicy {
  mode: AssessmentMode;
  sessionId: string | null;
  scheduleOrContestId: string | null;
  title: string | null;
  registrationNumber: string | null;
  antiCheatingEnabled: boolean;
  maxViolations: number;
  requireFullscreen: boolean;
  allowClipboard: boolean;
  showWatermark: boolean;
  allowAi: boolean;
  allowDiscussions: boolean;
  violationCount: number;
  isSuspended: boolean;
  remainingSeconds: number | null;
}

const recentViolationWindow = new Map<string, number>();

export async function getActiveAssessmentPolicy(userId: string): Promise<AssessmentPolicy> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      registrationNumber: true,
      studentProfile: { select: { id: true } },
    },
  });

  const practiceDefault: AssessmentPolicy = {
    mode: "PRACTICE",
    sessionId: null,
    scheduleOrContestId: null,
    title: null,
    registrationNumber: user?.registrationNumber || null,
    antiCheatingEnabled: false,
    maxViolations: 0,
    requireFullscreen: false,
    allowClipboard: true,
    showWatermark: false,
    allowAi: true,
    allowDiscussions: true,
    violationCount: 0,
    isSuspended: false,
    remainingSeconds: null,
  };

  if (!user || user.role !== "STUDENT" || !user.studentProfile?.id) {
    return practiceDefault;
  }

  const now = new Date();

  // 1. Check active restricted laboratory session
  const activeLabPart = await prisma.labParticipant.findFirst({
    where: {
      studentId: user.studentProfile.id,
      labSchedule: {
        status: "ACTIVE",
        scheduledStartAt: { lte: now },
        scheduledEndAt: { gte: now },
      },
    },
    include: {
      labSchedule: {
        select: {
          id: true,
          title: true,
          scheduledEndAt: true,
          subject: { select: { name: true, code: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  if (activeLabPart) {
    const remainingSeconds = Math.max(
      0,
      Math.floor((activeLabPart.labSchedule.scheduledEndAt.getTime() - now.getTime()) / 1000)
    );
    return {
      mode: "LAB",
      sessionId: activeLabPart.id,
      scheduleOrContestId: activeLabPart.labSchedule.id,
      title: activeLabPart.labSchedule.subject?.name || activeLabPart.labSchedule.title,
      registrationNumber: user.registrationNumber || activeLabPart.registrationNumber,
      antiCheatingEnabled: true,
      maxViolations: 3,
      requireFullscreen: true,
      allowClipboard: false,
      showWatermark: true,
      allowAi: false,
      allowDiscussions: false,
      violationCount: activeLabPart.violationCount,
      isSuspended: activeLabPart.isSuspended,
      remainingSeconds,
    };
  }

  // 2. Check active live contest participation
  const activeContestReg = await prisma.contestRegistration.findFirst({
    where: {
      userId: user.id,
      contest: {
        status: "LIVE",
        contestStartAt: { lte: now },
        contestEndAt: { gte: now },
      },
    },
    include: {
      contest: {
        select: {
          id: true,
          title: true,
          contestEndAt: true,
          antiCheatingEnabled: true,
        },
      },
    },
  });

  if (activeContestReg) {
    const remainingSeconds = activeContestReg.contest.contestEndAt
      ? Math.max(
          0,
          Math.floor((activeContestReg.contest.contestEndAt.getTime() - now.getTime()) / 1000)
        )
      : null;
    const restricted = activeContestReg.contest.antiCheatingEnabled;
    return {
      mode: "CONTEST",
      sessionId: activeContestReg.id,
      scheduleOrContestId: activeContestReg.contest.id,
      title: activeContestReg.contest.title,
      registrationNumber: user.registrationNumber || null,
      antiCheatingEnabled: restricted,
      maxViolations: 3,
      requireFullscreen: restricted,
      allowClipboard: !restricted,
      showWatermark: restricted,
      allowAi: false,
      allowDiscussions: false,
      violationCount: 0,
      isSuspended: false,
      remainingSeconds,
    };
  }

  // 3. Check HOD-configurable Practice Mode anti-cheating setting
  const practiceSetting = await prisma.platformSettings
    .findUnique({ where: { key: "practice_anti_cheating" } })
    .catch(() => null);
  const pVal = (practiceSetting?.value as Record<string, any> | null) || null;
  if (pVal?.enabled) {
    const windowStart = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const vCount = await prisma.auditLog.count({
      where: {
        actorId: user.id,
        action: "PRACTICE_VIOLATION",
        createdAt: { gte: windowStart },
      },
    });
    const maxV = Number(pVal.maxViolations || 3);
    return {
      ...practiceDefault,
      sessionId: `practice-${user.id}`,
      title: "Monitored Practice Session",
      antiCheatingEnabled: true,
      maxViolations: maxV,
      requireFullscreen: Boolean(pVal.requireFullscreen),
      allowClipboard: pVal.allowClipboard !== false,
      showWatermark: Boolean(pVal.showWatermark),
      violationCount: vCount,
      isSuspended: vCount >= maxV,
    };
  }

  return practiceDefault;
}

export async function recordAssessmentViolation(
  userId: string,
  input: { eventId?: string; type?: string; description?: string }
) {
  const policy = await getActiveAssessmentPolicy(userId);
  if (!policy.antiCheatingEnabled || !policy.sessionId) {
    throw new ApiError("Violation tracking is disabled in unrestricted practice mode", 400);
  }

  // Deduplicate rapid browser visibility + blur events within 3 seconds
  const dedupeKey = `${userId}:${policy.sessionId}`;
  const lastAt = recentViolationWindow.get(dedupeKey);
  if (lastAt && Date.now() - lastAt < 3000) {
    return {
      deduplicated: true,
      violationCount: policy.violationCount,
      maxViolations: policy.maxViolations,
      isSuspended: policy.isSuspended,
      action: policy.isSuspended ? "SUSPENDED" : "IGNORED_DUPLICATE",
    };
  }
  recentViolationWindow.set(dedupeKey, Date.now());

  if (policy.mode === "PRACTICE") {
    await prisma.auditLog.create({
      data: {
        actorId: userId,
        action: "PRACTICE_VIOLATION",
        resource: "PracticeSession",
        resourceId: policy.sessionId,
        details: { type: input.type || "TAB_SWITCH", description: input.description || "Monitored practice violation" },
      },
    });
    const nextCount = policy.violationCount + 1;
    const isSuspended = nextCount >= policy.maxViolations;
    return {
      deduplicated: false,
      violationCount: nextCount,
      isSuspended,
      action: isSuspended ? "SUSPENDED" : nextCount === 2 ? "FINAL_WARNING" : "WARNING",
    };
  }

  if (policy.mode === "LAB" && policy.scheduleOrContestId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { studentProfile: { select: { id: true } } },
    });
    const studentProfileId = user?.studentProfile?.id;
    if (!studentProfileId) throw new ApiError("Student profile not found", 404);

    const eventId = input.eventId || `${dedupeKey}-${Date.now()}`;
    const existingEvent = await prisma.violation.findUnique({ where: { eventId } });
    if (existingEvent) {
      return {
        deduplicated: true,
        violationCount: policy.violationCount,
        maxViolations: policy.maxViolations,
        isSuspended: policy.isSuspended,
        action: "IGNORED_DUPLICATE",
      };
    }

    const nextCount = policy.violationCount + 1;
    const shouldSuspend = nextCount >= policy.maxViolations;

    await prisma.$transaction([
      prisma.violation.create({
        data: {
          labScheduleId: policy.scheduleOrContestId,
          studentId: studentProfileId,
          type: (input.type as any) || "TAB_SWITCH",
          description: input.description || "Tab switch / focus loss detected",
          severity: shouldSuspend ? "HIGH" : nextCount === 2 ? "MEDIUM" : "LOW",
          eventId,
        },
      }),
      prisma.labParticipant.update({
        where: { id: policy.sessionId },
        data: {
          violationCount: nextCount,
          ...(shouldSuspend
            ? {
                isSuspended: true,
                suspensionReason: "Exceeded maximum allowed assessment violations (3)",
                suspensionAt: new Date(),
              }
            : {}),
        },
      }),
    ]);

    return {
      deduplicated: false,
      violationCount: nextCount,
      maxViolations: policy.maxViolations,
      isSuspended: shouldSuspend,
      action: shouldSuspend
        ? "SUSPENDED"
        : nextCount === 2
        ? "FINAL_WARNING"
        : "WARNING",
    };
  }

  return {
    deduplicated: false,
    violationCount: policy.violationCount,
    maxViolations: policy.maxViolations,
    isSuspended: policy.isSuspended,
    action: "WARNING",
  };
}

export async function reactivateLabSession(participantId: string, actorId: string) {
  const updated = await prisma.labParticipant.update({
    where: { id: participantId },
    data: {
      isSuspended: false,
      suspensionReason: null,
      suspensionAt: null,
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "LAB_SESSION_REACTIVATED",
      resource: "LabParticipant",
      resourceId: participantId,
    },
  });

  return updated;
}
