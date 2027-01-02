import crypto from "crypto";
import { Language, SubmissionStatus } from "@prisma/client";
import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";
import { enqueueSubmissionProcessing, getIo } from "./submission.service";
import { env } from "../config/env";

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
  compilerAccessStatus?: "ACTIVE" | "REVIEW_LOCKED" | "SUSPENDED" | "ACTIVE_AFTER_EXPIRY";
  suspensionStartAt?: string | null;
  suspensionExpiresAt?: string | null;
  suspensionDurationHours: number;
  lastViolation?: {
    type: string;
    timestamp: string;
    reviewStatus: string;
    reviewNotes?: string | null;
    reviewedAt?: string | null;
  } | null;
  remainingSeconds: number | null;
  autoSubmittedAt: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
}

const recentViolationWindow = new Map<string, number>();
const seenViolationEventIds = new Map<string, number>();

const LEASE_TTL_SECONDS = 45;
const LEASE_STALE_MS = LEASE_TTL_SECONDS * 1000;

const NON_VIOLATION_EVENTS = new Set([
  "CONCURRENT_SESSION",
  "MULTIPLE_TABS",
  "MULTIPLE_SESSIONS",
  "NETWORK_INTERRUPTION",
  "SOCKET_RECONNECT",
  "HEARTBEAT_RENEWAL",
  "BACKEND_RESTART",
  "COMPONENT_REMOUNT",
  "RUN",
  "SUBMIT",
  "RUNTIME_INPUT",
  "LANGUAGE_SWITCH",
  "QUESTION_SWITCH",
  "SCOREBOARD_VIEW",
  "INTERNAL_NAVIGATION",
]);

const FOCUS_INCIDENT_TYPES = new Set([
  "TAB_SWITCH",
  "WINDOW_BLUR",
  "WINDOW_FOCUS_LOST",
  "FULLSCREEN_EXIT",
]);

const SUSPENSION_DURATION_HOURS = 24;

type DbViolationType =
  | "TAB_SWITCH"
  | "COPY_PASTE"
  | "CONTEXT_MENU"
  | "FULLSCREEN_EXIT"
  | "UNAUTHORIZED_NAVIGATION"
  | "MULTIPLE_SESSIONS"
  | "NETWORK_INTERRUPTION"
  | "OTHER";

/**
 * Normalize client violation event names into valid Prisma `ViolationType` enum
 * values while keeping the exact incident label in description so Prisma never
 * crashes with an invalid enum value on clipboard/focus/session events.
 */
function normalizeViolationType(raw?: string): { dbType: DbViolationType; label: string } {
  const upper = String(raw || "TAB_SWITCH").trim().toUpperCase();
  switch (upper) {
    case "COPY_ATTEMPT":
    case "PASTE_ATTEMPT":
    case "CUT_ATTEMPT":
    case "DRAG_DROP_ATTEMPT":
    case "COPY_PASTE":
      return { dbType: "COPY_PASTE", label: upper };
    case "CONTEXT_MENU":
      return { dbType: "CONTEXT_MENU", label: upper };
    case "FULLSCREEN_EXIT":
      return { dbType: "FULLSCREEN_EXIT", label: upper };
    case "TAB_SWITCH":
    case "WINDOW_BLUR":
    case "WINDOW_FOCUS_LOST":
      return { dbType: "TAB_SWITCH", label: upper };
    case "PAGE_EXIT":
    case "UNAUTHORIZED_NAVIGATION":
      return { dbType: "UNAUTHORIZED_NAVIGATION", label: upper };
    case "MULTIPLE_TABS":
    case "MULTIPLE_SESSIONS":
    case "CONCURRENT_SESSION":
      return { dbType: "MULTIPLE_SESSIONS", label: upper };
    case "NETWORK_INTERRUPTION":
      return { dbType: "NETWORK_INTERRUPTION", label: upper };
    default:
      return { dbType: "OTHER", label: upper || "OTHER" };
  }
}

function getDefaultMaxViolations(): number {
  const v = Number(env.MAX_ASSESSMENT_VIOLATIONS);
  return Number.isFinite(v) && v >= 1 && v <= 10 ? v : 3;
}

async function getAssessmentThresholds() {
  const row = await prisma.platformSettings
    .findUnique({ where: { key: "assessment_policy_config" } })
    .catch(() => null);
  const val = (row?.value as Record<string, any> | null) || {};
  const savedLab = Number(val.maxLabViolations || val.maxViolations || 0);
  const savedContest = Number(val.maxContestViolations || val.maxViolations || 0);
  const defaultMax = getDefaultMaxViolations();
  const maxLabViolations = Number.isFinite(savedLab) && savedLab >= 1 && savedLab <= 10 ? savedLab : defaultMax;
  const maxContestViolations = Number.isFinite(savedContest) && savedContest >= 1 && savedContest <= 10 ? savedContest : defaultMax;
  const byScope = (val.byScope as Record<string, number> | undefined) || {};
  return {
    maxLabViolations,
    maxContestViolations,
    byScope,
    gracePeriodMs: Math.max(1000, Math.min(300000, Number(val.gracePeriodMs || 3000))),
  };
}

/**
 * Seed the institutional anti-cheating policy defaults into PostgreSQL if they are
 * not already present. Additive and idempotent: never overwrites an existing saved
 * policy, so admin changes survive restarts. Safe to run on every boot.
 */
export async function ensureDefaultInstitutionalPolicy(): Promise<void> {
  const [cfg, practice] = await Promise.all([
    prisma.platformSettings.findUnique({ where: { key: "assessment_policy_config" } }).catch(() => null),
    prisma.platformSettings.findUnique({ where: { key: "practice_anti_cheating" } }).catch(() => null),
  ]);
  const defaultMax = getDefaultMaxViolations();
  if (!cfg) {
    await prisma.platformSettings.create({
      data: {
        key: "assessment_policy_config",
        value: {
          maxLabViolations: defaultMax,
          maxContestViolations: defaultMax,
          gracePeriodMs: 3000,
        },
      },
    }).catch(() => {});
  }
  if (!practice) {
    await prisma.platformSettings.create({
      data: {
        key: "practice_anti_cheating",
        value: {
          enabled: true,
          maxViolations: defaultMax,
          requireFullscreen: false,
          allowClipboard: false,
          showWatermark: true,
        },
      },
    }).catch(() => {});
  }
}

export async function getHodAntiCheatingPolicy() {
  const [cfg, practice] = await Promise.all([
    prisma.platformSettings.findUnique({ where: { key: "assessment_policy_config" } }).catch(() => null),
    prisma.platformSettings.findUnique({ where: { key: "practice_anti_cheating" } }).catch(() => null),
  ]);
  const cVal = (cfg?.value as Record<string, any> | null) || {};
  const pVal = (practice?.value as Record<string, any> | null) || {};
  const updatedAt = cfg?.updatedAt || practice?.updatedAt || null;
  const updatedBy = cfg?.updatedBy || practice?.updatedBy || null;
  const savedMax = Number(cVal.maxLabViolations || cVal.maxViolations || 0);
  const maxViolations = Number.isFinite(savedMax) && savedMax >= 1 && savedMax <= 5 ? savedMax : getDefaultMaxViolations();
  return {
    maxLabViolations: maxViolations,
    maxContestViolations: maxViolations,
    practiceMaxViolations: maxViolations,
    suspensionDurationHours: SUSPENSION_DURATION_HOURS,
    gracePeriodMs: Math.max(1000, Math.min(300000, Number(cVal.gracePeriodMs || 3000))),
    gracePeriodSeconds: Math.round(Math.max(1000, Math.min(300000, Number(cVal.gracePeriodMs || 3000))) / 1000),
    practiceStrictEnabled: Boolean(pVal.enabled),
    practiceRequireFullscreen: false,
    practiceAllowClipboard: pVal.allowClipboard !== false,
    forcedFullscreen: false,
    automaticMaximization: false,
    internalNavigationViolation: false,
    startNewSessionBypass: false,
    updatedAt: updatedAt ? new Date(updatedAt).toISOString() : null,
    updatedBy,
  };
}

export async function updateHodAntiCheatingPolicy(
  actorId: string,
  input: {
    maxLabViolations?: number;
    maxContestViolations?: number;
    gracePeriodMs?: number;
    practiceStrictEnabled?: boolean;
    practiceAllowClipboard?: boolean;
  }
) {
  const current = await getHodAntiCheatingPolicy();
  const nextGracePeriodMs = Math.max(
    1000,
    Math.min(300000, Number(input.gracePeriodMs ?? current.gracePeriodMs))
  );

  const clampMax = (v: number, current: number): number =>
    Number.isFinite(v) ? Math.max(1, Math.min(10, v)) : current;
  const nextMaxLab = clampMax(input.maxLabViolations ?? current.maxLabViolations, current.maxLabViolations);
  const nextMaxContest = clampMax(input.maxContestViolations ?? current.maxContestViolations, current.maxContestViolations);

  const nextCfg = {
    maxLabViolations: nextMaxLab,
    maxContestViolations: nextMaxContest,
    gracePeriodMs: nextGracePeriodMs,
  };
  const nextPractice = {
    enabled: input.practiceStrictEnabled ?? current.practiceStrictEnabled,
    maxViolations: nextMaxLab,
    requireFullscreen: false,
    allowClipboard: input.practiceAllowClipboard ?? current.practiceAllowClipboard,
    showWatermark: Boolean(input.practiceStrictEnabled ?? current.practiceStrictEnabled),
  };

  const [cfgRow, practiceRow] = await Promise.all([
    prisma.platformSettings.upsert({
      where: { key: "assessment_policy_config" },
      create: { key: "assessment_policy_config", value: nextCfg, updatedBy: actorId },
      update: { value: nextCfg, updatedBy: actorId },
    }),
    prisma.platformSettings.upsert({
      where: { key: "practice_anti_cheating" },
      create: { key: "practice_anti_cheating", value: nextPractice, updatedBy: actorId },
      update: { value: nextPractice, updatedBy: actorId },
    }),
    prisma.auditLog.create({
      data: {
        actorId,
        action: "HOD_ANTI_CHEATING_POLICY_UPDATED",
        resource: "PlatformSettings",
        resourceId: "assessment_policy_config",
        details: {
          previous: { gracePeriodMs: current.gracePeriodMs, practiceStrictEnabled: current.practiceStrictEnabled },
          next: { gracePeriodMs: nextGracePeriodMs, practiceStrictEnabled: nextPractice.enabled },
        },
      },
    }),
  ]);

  // Invalidate any cached policy so all portals consume the saved values immediately.
  void prisma.platformSettings
    .findUnique({ where: { key: "assessment_policy_config" } })
    .catch(() => {});

  return getHodAntiCheatingPolicy();
}

interface SuspensionState {
  active: boolean;
  suspendedAt: string | null;
  expiresAt: string;
  expired?: boolean;
}

async function getUserSuspension(userId: string): Promise<SuspensionState | null> {
  const suspSetting = await prisma.platformSettings
    .findUnique({ where: { key: `suspension:${userId}` } })
    .catch(() => null);
  const suspVal = (suspSetting?.value as Record<string, any> | null) || null;
  if (!suspVal?.expiresAt) return null;
  const expMs = new Date(suspVal.expiresAt).getTime();
  if (Date.now() < expMs) {
    return {
      active: true,
      suspendedAt: suspVal.suspendedAt || null,
      expiresAt: suspVal.expiresAt,
    };
  }
  // Expired suspension: clean up so access is restored on the next policy read.
  await Promise.all([
    prisma.platformSettings.delete({ where: { key: `suspension:${userId}` } }).catch(() => {}),
    prisma.user.update({ where: { id: userId }, data: { isSuspended: false, suspensionReason: null } }).catch(() => {}),
    prisma.auditLog
      .create({
        data: { actorId: userId, action: "SUSPENSION_EXPIRED", resource: "User", resourceId: userId },
      })
      .catch(() => {}),
  ]);
  return { active: false, expired: true, expiresAt: suspVal.expiresAt, suspendedAt: null };
}

function applySuspensionOverlay(
  policy: AssessmentPolicy,
  suspension: SuspensionState | null
): AssessmentPolicy {
  if (!suspension) return policy;
  if (suspension.expired) {
    return {
      ...policy,
      isSuspended: false,
      violationCount: 0,
      compilerAccessStatus: "ACTIVE_AFTER_EXPIRY",
      suspensionStartAt: null,
      suspensionExpiresAt: null,
    };
  }
  return {
    ...policy,
    isSuspended: true,
    compilerAccessStatus: "SUSPENDED",
    suspensionStartAt: suspension.suspendedAt,
    suspensionExpiresAt: suspension.expiresAt,
  };
}

async function broadcastNewViolation(
  userId: string,
  studentId: string | null | undefined,
  policy: AssessmentPolicy,
  type: string | null | undefined,
  description: string | null | undefined
) {
  try {
    const io = getIo();
    if (!io) return;
    let studentName: string | null = null;
    let registrationNumber: string | null = null;
    if (studentId) {
      const sp = await prisma.studentProfile
        .findUnique({ where: { id: studentId }, select: { user: { select: { fullName: true, registrationNumber: true } } } })
        .catch(() => null);
      studentName = sp?.user?.fullName || null;
      registrationNumber = sp?.user?.registrationNumber || null;
    }

    // Resolve assigned faculty (via LabAllocation) to send persistent + Socket.IO notifications
    const targetFacultyUserIds = new Set<string>();
    if (registrationNumber) {
      const allocs = await prisma.labAllocation
        .findMany({
          where: { isActive: true, student: { registrationNumber } },
          include: { faculty: { select: { email: true, employeeId: true } } },
        })
        .catch(() => []);
      const emailPrefixes = allocs
        .map((a) => a.faculty?.email?.split("@")[0])
        .filter((p): p is string => Boolean(p));
      const empIds = allocs
        .map((a) => a.faculty?.employeeId)
        .filter((e): e is string => Boolean(e));
      if (emailPrefixes.length > 0 || empIds.length > 0) {
        const facUsers = await prisma.user
          .findMany({
            where: {
              role: "FACULTY",
              OR: [
                ...(empIds.length > 0 ? [{ registrationNumber: { in: empIds } }] : []),
                ...emailPrefixes.map((p) => ({ email: { startsWith: `${p}@`, mode: "insensitive" as const } })),
              ],
            },
            select: { id: true },
          })
          .catch(() => []);
        for (const fu of facUsers) targetFacultyUserIds.add(fu.id);
      }
    }
    if (targetFacultyUserIds.size === 0) {
      const hods = await prisma.user
        .findMany({ where: { role: { in: ["ADMIN", "SUPER_ADMIN"] } }, select: { id: true }, take: 3 })
        .catch(() => []);
      for (const h of hods) targetFacultyUserIds.add(h.id);
    }

    if (targetFacultyUserIds.size > 0) {
      const title = `Violation Review Required: ${registrationNumber || "Student"}`;
      const content = `${studentName || registrationNumber || "A student"} reached ${policy.maxViolations}/${policy.maxViolations} violations (${type || "TAB_SWITCH"}). Review pending.`;
      await prisma.notification
        .createMany({
          data: Array.from(targetFacultyUserIds).map((uid) => ({
            userId: uid,
            type: "WARNING",
            title,
            content,
            link: "/faculty/violations",
          })),
          skipDuplicates: true,
        })
        .catch(() => {});
      for (const uid of targetFacultyUserIds) {
        io.to(`user:${uid}`).emit("notification:new", { title, content, link: "/faculty/violations" });
        io.to(`user:${uid}`).emit("violation:new", { userId, studentId, registrationNumber, type });
      }
    }

    const payload = {
      userId,
      studentId,
      studentName,
      registrationNumber,
      type: type || "TAB_SWITCH",
      description,
      mode: policy.mode,
      sessionId: policy.sessionId,
      violationCount: policy.violationCount,
      maxViolations: policy.maxViolations,
      isSuspended: policy.isSuspended,
      recordedAt: new Date().toISOString(),
    };
    io.emit("violation:recorded", payload);
    io.emit("violation:new", payload);
    io.emit("policy:updated", { source: "assessment-policy", updatedAt: new Date().toISOString() });
  } catch {}
}

export async function getActiveAssessmentPolicy(userId: string): Promise<AssessmentPolicy> {
  const [user, thresholds] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        registrationNumber: true,
        studentProfile: { select: { id: true } },
      },
    }),
    getAssessmentThresholds(),
  ]);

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
    suspensionDurationHours: SUSPENSION_DURATION_HOURS,
    remainingSeconds: null,
    autoSubmittedAt: null,
    updatedAt: null,
    updatedBy: null,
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
    const labSubjectCode = String(activeLabPart.labSchedule.subject?.code || "").toUpperCase();
    const scopedMax = Number(thresholds.byScope?.[labSubjectCode] || thresholds.maxLabViolations || 5);
    const base: AssessmentPolicy = {
      mode: "LAB",
      sessionId: activeLabPart.id,
      scheduleOrContestId: activeLabPart.labSchedule.id,
      title: activeLabPart.labSchedule.subject?.name || activeLabPart.labSchedule.title,
      registrationNumber: user.registrationNumber || activeLabPart.registrationNumber,
      antiCheatingEnabled: true,
      maxViolations: Number.isFinite(scopedMax) && scopedMax >= 1 ? scopedMax : 5,
      requireFullscreen: true,
      allowClipboard: false,
      showWatermark: true,
      allowAi: false,
      allowDiscussions: false,
      violationCount: activeLabPart.violationCount,
      isSuspended: activeLabPart.isSuspended,
      suspensionDurationHours: SUSPENSION_DURATION_HOURS,
      remainingSeconds,
      autoSubmittedAt: activeLabPart.autoSubmittedAt?.toISOString() || null,
      updatedAt: activeLabPart.updatedAt?.toISOString() || null,
      updatedBy: null,
    };
    const suspension = await getUserSuspension(user.id);
    return applySuspensionOverlay(base, suspension);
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
    const base: AssessmentPolicy = {
      mode: "CONTEST",
      sessionId: activeContestReg.id,
      scheduleOrContestId: activeContestReg.contest.id,
      title: activeContestReg.contest.title,
      registrationNumber: user.registrationNumber || null,
      antiCheatingEnabled: restricted,
      maxViolations: thresholds.maxContestViolations,
      requireFullscreen: false,
      allowClipboard: !restricted,
      showWatermark: restricted,
      allowAi: false,
      allowDiscussions: false,
      violationCount: activeContestReg.violationCount,
      isSuspended: activeContestReg.isSuspended,
      suspensionDurationHours: SUSPENSION_DURATION_HOURS,
      remainingSeconds,
      autoSubmittedAt: activeContestReg.autoSubmittedAt?.toISOString() || null,
      updatedAt: null,
      updatedBy: null,
    };
    const suspension = await getUserSuspension(user.id);
    return applySuspensionOverlay(base, suspension);
  }

  // 2b. Check active live Coding Battle participation (mandatory fullscreen + 3-strike guard)
  const activeBattlePart = await prisma.battleParticipant.findFirst({
    where: {
      userId: user.id,
      battle: { status: "STARTED" },
    },
    include: {
      battle: {
        select: {
          id: true,
          title: true,
          startedAt: true,
          timeLimitMinutes: true,
        },
      },
    },
    orderBy: { joinedAt: "desc" },
  });

  if (activeBattlePart) {
    const startMs = activeBattlePart.battle.startedAt
      ? new Date(activeBattlePart.battle.startedAt).getTime()
      : now.getTime();
    const endMs = startMs + (activeBattlePart.battle.timeLimitMinutes || 30) * 60_000;
    const remainingSeconds = Math.max(0, Math.floor((endMs - now.getTime()) / 1000));
    const battleMax = Number(thresholds.byScope?.BATTLE || thresholds.maxContestViolations || 5);
    const base: AssessmentPolicy = {
      mode: "CONTEST",
      sessionId: activeBattlePart.id,
      scheduleOrContestId: activeBattlePart.battle.id,
      title: activeBattlePart.battle.title,
      registrationNumber: user.registrationNumber || null,
      antiCheatingEnabled: true,
      maxViolations: Number.isFinite(battleMax) && battleMax >= 1 ? battleMax : 5,
      requireFullscreen: true,
      allowClipboard: false,
      showWatermark: true,
      allowAi: false,
      allowDiscussions: false,
      violationCount: activeBattlePart.violationCount,
      isSuspended: activeBattlePart.isSuspended,
      suspensionDurationHours: SUSPENSION_DURATION_HOURS,
      remainingSeconds,
      autoSubmittedAt: activeBattlePart.autoSubmittedAt?.toISOString() || null,
      updatedAt: null,
      updatedBy: null,
    };
    const suspension = await getUserSuspension(user.id);
    return applySuspensionOverlay(base, suspension);
  }

  // 3. Check HOD-configurable Practice Mode anti-cheating setting
  const practiceSetting = await prisma.platformSettings
    .findUnique({ where: { key: "practice_anti_cheating" } })
    .catch(() => null);
  const pVal = (practiceSetting?.value as Record<string, any> | null) || null;
  if (pVal?.enabled) {
    const windowStart = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const sessionId = `practice-${user.id}`;
    const latestReactivated = await prisma.auditLog.findFirst({
      where: {
        action: "PRACTICE_SESSION_REACTIVATED",
        resourceId: sessionId,
        createdAt: { gte: windowStart },
      },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true },
    });
    let effectiveStart =
      latestReactivated && latestReactivated.createdAt > windowStart
        ? latestReactivated.createdAt
        : windowStart;

    const studentProfile = await prisma.studentProfile.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    const [suspSetting, latestViolation] = await Promise.all([
      prisma.platformSettings.findUnique({ where: { key: `suspension:${user.id}` } }).catch(() => null),
      studentProfile
        ? prisma.violation.findFirst({
            where: { studentId: studentProfile.id, attemptId: sessionId },
            orderBy: { createdAt: "desc" },
            select: { type: true, createdAt: true, reviewStatus: true, reviewNotes: true, reviewedAt: true },
          })
        : Promise.resolve(null),
    ]);

    if (
      latestViolation?.reviewStatus === "DISMISSED" &&
      latestViolation.reviewedAt &&
      latestViolation.reviewedAt > effectiveStart
    ) {
      effectiveStart = latestViolation.reviewedAt;
    }

    const [auditViolCount, formalViolCount] = await Promise.all([
      prisma.auditLog.count({
        where: {
          actorId: user.id,
          action: "PRACTICE_VIOLATION",
          createdAt: { gte: effectiveStart },
        },
      }),
      studentProfile
        ? prisma.violation.count({
            where: {
              studentId: studentProfile.id,
              attemptId: sessionId,
              reviewStatus: { not: "DISMISSED" },
              createdAt: { gte: effectiveStart },
            },
          })
        : Promise.resolve(0),
    ]);
    const maxV = thresholds.maxLabViolations;
    const hasPendingReview = latestViolation?.reviewStatus === "PENDING";
    const vCount = hasPendingReview ? maxV : Math.min(maxV, Math.max(auditViolCount, formalViolCount));

    const suspVal = (suspSetting?.value as Record<string, any> | null) || null;
    let compilerAccessStatus: "ACTIVE" | "REVIEW_LOCKED" | "SUSPENDED" | "ACTIVE_AFTER_EXPIRY" = "ACTIVE";
    let suspensionStartAt: string | null = null;
    let suspensionExpiresAt: string | null = null;
    let activeSuspended = hasPendingReview || vCount >= maxV;

    if (suspVal?.expiresAt) {
      const expMs = new Date(suspVal.expiresAt).getTime();
      if (Date.now() < expMs) {
        compilerAccessStatus = "SUSPENDED";
        suspensionStartAt = suspVal.suspendedAt || null;
        suspensionExpiresAt = suspVal.expiresAt;
        activeSuspended = true;
      } else {
        await Promise.all([
          prisma.platformSettings.delete({ where: { key: `suspension:${user.id}` } }).catch(() => {}),
          prisma.user.update({ where: { id: user.id }, data: { isSuspended: false, suspensionReason: null } }).catch(() => {}),
          prisma.auditLog.create({
            data: { actorId: user.id, action: "SUSPENSION_EXPIRED", resource: "User", resourceId: user.id },
          }).catch(() => {}),
        ]);
        compilerAccessStatus = "ACTIVE_AFTER_EXPIRY";
        activeSuspended = false;
      }
    } else if (vCount >= maxV) {
      compilerAccessStatus = "REVIEW_LOCKED";
    }

    const base: AssessmentPolicy = {
      ...practiceDefault,
      sessionId,
      title: "Strict Practice Mode",
      antiCheatingEnabled: true,
      maxViolations: maxV,
      requireFullscreen: false,
      allowClipboard: false,
      showWatermark: Boolean(pVal.showWatermark),
      allowAi: false,
      violationCount: vCount,
      isSuspended: activeSuspended,
      suspensionDurationHours: SUSPENSION_DURATION_HOURS,
      compilerAccessStatus,
      suspensionStartAt,
      suspensionExpiresAt,
      lastViolation: latestViolation
        ? {
            type: latestViolation.type,
            timestamp: latestViolation.createdAt.toISOString(),
            reviewStatus: latestViolation.reviewStatus,
            reviewNotes: latestViolation.reviewNotes,
            reviewedAt: latestViolation.reviewedAt?.toISOString() || null,
          }
        : null,
      updatedAt: practiceSetting?.updatedAt?.toISOString() || null,
      updatedBy: practiceSetting?.updatedBy || null,
    };
    const suspension = await getUserSuspension(user.id);
    return applySuspensionOverlay(base, suspension);
  }

  return practiceDefault;
}

export async function assertAssessmentNotLocked(userId: string): Promise<void> {
  const policy = await getActiveAssessmentPolicy(userId);
  if (policy.isSuspended) {
    if (policy.compilerAccessStatus === "SUSPENDED" && policy.suspensionExpiresAt) {
      throw new ApiError(
        `COMPILER ACCESS SUSPENDED — Expires at ${new Date(policy.suspensionExpiresAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.`,
        403
      );
    }
    throw new ApiError(
      `ANTI-CHEATING VIOLATION DETECTED (${policy.violationCount}/${policy.maxViolations || 1}) — Temporarily locked pending faculty/HOD review.`,
      403
    );
  }
}

function extractTabPrefix(token?: string | null): string | null {
  if (!token) return null;
  const idx = token.lastIndexOf("-");
  if (idx <= 0) return null;
  return token.slice(0, idx);
}

function isSameSessionLease(
  existingToken: string | null | undefined,
  tabId: string | undefined,
  currentLeaseToken: string | undefined
): boolean {
  if (!existingToken) return true;
  if (currentLeaseToken && existingToken === currentLeaseToken) return true;
  if (tabId && existingToken.startsWith(`${tabId}-`)) return true;
  if (tabId && extractTabPrefix(existingToken) === tabId) return true;
  return false;
}

export async function acquireAssessmentLease(
  userId: string,
  tabId?: string,
  takeover = false,
  currentLeaseToken?: string
) {
  const policy = await getActiveAssessmentPolicy(userId);
  const cleanTab = String(tabId || "tab").trim().slice(0, 64) || "tab";
  const newToken = `${cleanTab}-${crypto.randomUUID().slice(0, 8)}`;
  if (!policy.sessionId || policy.mode === "PRACTICE") {
    return {
      leaseToken: currentLeaseToken && currentLeaseToken.startsWith(`${cleanTab}-`) ? currentLeaseToken : newToken,
      conflictDetected: false,
      rejected: false,
      policy,
    };
  }

  const now = new Date();
  const staleCutoff = new Date(Date.now() - LEASE_STALE_MS);

  // Atomic check-and-renew / reject-without-overwriting helper.
  // CRITICAL: Never overwrite the legitimate active tab's lease on a non-takeover conflict,
  // and NEVER award anti-cheating strikes for lease conflicts or reconnects.
  const evaluateLease = (existingToken: string | null | undefined, lastHeartbeatAt: Date | null | undefined) => {
    const isFresh = Boolean(existingToken && lastHeartbeatAt && lastHeartbeatAt > staleCutoff);
    const sameSession = isSameSessionLease(existingToken, cleanTab, currentLeaseToken);
    if (!isFresh || sameSession || takeover) {
      const tokenToUse = sameSession && existingToken ? existingToken : newToken;
      return { conflictDetected: false, rejected: false, tokenToUse };
    }
    return { conflictDetected: true, rejected: true, tokenToUse: null };
  };

  if (policy.mode === "LAB") {
    const existing = await prisma.labParticipant.findUnique({
      where: { id: policy.sessionId },
      select: { activeAttemptToken: true, lastHeartbeatAt: true },
    });
    const decision = evaluateLease(existing?.activeAttemptToken, existing?.lastHeartbeatAt);
    if (decision.rejected) {
      return { leaseToken: null, conflictDetected: true, rejected: true, policy };
    }
    await prisma.labParticipant.update({
      where: { id: policy.sessionId },
      data: {
        activeAttemptToken: decision.tokenToUse,
        lastHeartbeatAt: now,
        lastActivityAt: now,
        isOnline: true,
      },
    });
    return { leaseToken: decision.tokenToUse, conflictDetected: false, rejected: false, policy };
  }

  if (policy.mode === "CONTEST") {
    const existingReg = await prisma.contestRegistration.findUnique({
      where: { id: policy.sessionId },
      select: { activeAttemptToken: true, lastHeartbeatAt: true },
    });
    if (existingReg) {
      const decision = evaluateLease(existingReg.activeAttemptToken, existingReg.lastHeartbeatAt);
      if (decision.rejected) {
        return { leaseToken: null, conflictDetected: true, rejected: true, policy };
      }
      await prisma.contestRegistration.update({
        where: { id: policy.sessionId },
        data: { activeAttemptToken: decision.tokenToUse, lastHeartbeatAt: now },
      });
      return { leaseToken: decision.tokenToUse, conflictDetected: false, rejected: false, policy };
    }

    const existingBattle = await prisma.battleParticipant.findUnique({
      where: { id: policy.sessionId },
      select: { activeAttemptToken: true, lastHeartbeatAt: true },
    });
    if (existingBattle) {
      const decision = evaluateLease(existingBattle.activeAttemptToken, existingBattle.lastHeartbeatAt);
      if (decision.rejected) {
        return { leaseToken: null, conflictDetected: true, rejected: true, policy };
      }
      await prisma.battleParticipant.update({
        where: { id: policy.sessionId },
        data: { activeAttemptToken: decision.tokenToUse, lastHeartbeatAt: now },
      });
      return { leaseToken: decision.tokenToUse, conflictDetected: false, rejected: false, policy };
    }
  }

  return { leaseToken: newToken, conflictDetected: false, rejected: false, policy };
}

export async function heartbeatAssessmentLease(
  userId: string,
  leaseToken?: string,
  _activity?: "CODING" | "EXECUTING" | "IDLE",
  tabId?: string
) {
  const policy = await getActiveAssessmentPolicy(userId);
  if (!policy.sessionId || policy.mode === "PRACTICE") {
    return { valid: true, displaced: false, policy };
  }
  const now = new Date();
  const cleanTab = tabId ? String(tabId).trim().slice(0, 64) : undefined;

  const checkMatches = (existingToken: string | null | undefined) => {
    if (!existingToken) return true;
    return isSameSessionLease(existingToken, cleanTab, leaseToken);
  };

  if (policy.mode === "LAB") {
    const part = await prisma.labParticipant.findUnique({
      where: { id: policy.sessionId },
      select: { activeAttemptToken: true },
    });
    if (!checkMatches(part?.activeAttemptToken)) {
      return { valid: false, displaced: true, policy };
    }
    await prisma.labParticipant.update({
      where: { id: policy.sessionId },
      data: { lastHeartbeatAt: now, lastActivityAt: now, isOnline: true },
    });
  } else if (policy.mode === "CONTEST") {
    const reg = await prisma.contestRegistration.findUnique({
      where: { id: policy.sessionId },
      select: { activeAttemptToken: true },
    });
    if (reg) {
      if (!checkMatches(reg.activeAttemptToken)) {
        return { valid: false, displaced: true, policy };
      }
      await prisma.contestRegistration.update({
        where: { id: policy.sessionId },
        data: { lastHeartbeatAt: now },
      });
    } else {
      const bp = await prisma.battleParticipant.findUnique({
        where: { id: policy.sessionId },
        select: { activeAttemptToken: true },
      });
      if (bp) {
        if (!checkMatches(bp.activeAttemptToken)) {
          return { valid: false, displaced: true, policy };
        }
        await prisma.battleParticipant.update({
          where: { id: policy.sessionId },
          data: { lastHeartbeatAt: now },
        });
      }
    }
  }
  return { valid: true, displaced: false, policy };
}

async function performAutoSubmission(params: {
  userId: string;
  policy: AssessmentPolicy;
  code?: string;
  language?: string;
  problemId?: string;
  reason: string;
}) {
  if (!params.code?.trim() || !params.problemId) return null;
  const lang = (["C", "CPP", "JAVA", "PYTHON", "JAVASCRIPT"].includes(String(params.language).toUpperCase())
    ? String(params.language).toUpperCase()
    : "PYTHON") as Language;

  const [problemRow, questionRow] = await Promise.all([
    prisma.problem.findUnique({ where: { id: params.problemId }, select: { id: true } }),
    prisma.question.findUnique({ where: { id: params.problemId }, select: { id: true } }),
  ]);
  if (!problemRow && !questionRow) return null;

  const sub = await prisma.submission.create({
    data: {
      userId: params.userId,
      problemId: problemRow ? params.problemId : null,
      questionId: questionRow ? params.problemId : null,
      contestId: params.policy.mode === "CONTEST" ? params.policy.scheduleOrContestId : null,
      labScheduleId: params.policy.mode === "LAB" ? params.policy.scheduleOrContestId : null,
      language: lang,
      code: params.code,
      status: SubmissionStatus.QUEUED,
      score: 0,
      obtainedMarks: 0,
      totalTestCases: 0,
      passedTestCases: 0,
    },
  });

  // Enqueue evaluation safely; never penalize student if compiler is unavailable
  enqueueSubmissionProcessing({
    submissionId: sub.id,
    code: params.code,
    language: lang,
    problemId: params.problemId,
    userId: params.userId,
    contestId: params.policy.mode === "CONTEST" ? params.policy.scheduleOrContestId || undefined : undefined,
  }).catch(() => {});

  return sub.id;
}

export async function recordAssessmentViolation(
  userId: string,
  input: {
    eventId?: string;
    type?: string;
    description?: string;
    code?: string;
    language?: string;
    problemId?: string;
  }
) {
  const [policy, thresholds] = await Promise.all([
    getActiveAssessmentPolicy(userId),
    getAssessmentThresholds(),
  ]);
  if (!policy.antiCheatingEnabled || !policy.sessionId) {
    throw new ApiError("Violation tracking is disabled in unrestricted practice mode", 400);
  }
  if (policy.isSuspended || policy.violationCount >= policy.maxViolations) {
    return {
      deduplicated: true,
      violationCount: policy.maxViolations,
      maxViolations: policy.maxViolations,
      isSuspended: true,
      action: "SUSPENDED",
    };
  }

  // Never generate anti-cheating strikes for reconnects, session lease renewals,
  // concurrent tab detection, network blips, or normal IDE/navigation interactions.
  const normalized = normalizeViolationType(input.type);
  if (NON_VIOLATION_EVENTS.has(normalized.label)) {
    return {
      deduplicated: true,
      violationCount: policy.violationCount,
      maxViolations: policy.maxViolations,
      isSuspended: policy.isSuspended,
      action: "IGNORED_NON_VIOLATION",
    };
  }

  // Idempotency by unique client incident eventId + cross-type focus incident dedup (1500ms)
  const fullDescription = input.description
    ? `[${normalized.label}] ${input.description}`
    : `[${normalized.label}] Policy violation detected`;
  const dedupeKey = `${userId}:${policy.sessionId}:${normalized.label}`;
  const focusGroupKey = `${userId}:${policy.sessionId}:FOCUS_INCIDENT`;
  if (input.eventId && seenViolationEventIds.has(input.eventId)) {
    return {
      deduplicated: true,
      violationCount: policy.violationCount,
      maxViolations: policy.maxViolations,
      isSuspended: policy.isSuspended,
      action: policy.isSuspended ? "SUSPENDED" : "IGNORED_DUPLICATE",
    };
  }
  const lastAt = recentViolationWindow.get(dedupeKey);
  if (lastAt && Date.now() - lastAt < 800) {
    return {
      deduplicated: true,
      violationCount: policy.violationCount,
      maxViolations: policy.maxViolations,
      isSuspended: policy.isSuspended,
      action: policy.isSuspended ? "SUSPENDED" : "IGNORED_DUPLICATE",
    };
  }
  if (FOCUS_INCIDENT_TYPES.has(normalized.label)) {
    const lastFocusAt = recentViolationWindow.get(focusGroupKey);
    if (lastFocusAt && Date.now() - lastFocusAt < 1500) {
      return {
        deduplicated: true,
        violationCount: policy.violationCount,
        maxViolations: policy.maxViolations,
        isSuspended: policy.isSuspended,
        action: policy.isSuspended ? "SUSPENDED" : "IGNORED_DUPLICATE",
      };
    }
    recentViolationWindow.set(focusGroupKey, Date.now());
  }
  recentViolationWindow.set(dedupeKey, Date.now());
  if (input.eventId) {
    if (seenViolationEventIds.size > 2000) seenViolationEventIds.clear();
    seenViolationEventIds.set(input.eventId, Date.now());
  }

  if (policy.mode === "PRACTICE") {
    const nextCount = policy.violationCount + 1;
    const isFinalViolation = nextCount >= policy.maxViolations;
    const eventId = input.eventId || `${dedupeKey}-${Date.now()}`;
    const userRow = await prisma.user.findUnique({
      where: { id: userId },
      select: { registrationNumber: true, studentProfile: { select: { id: true } } },
    });

    let ensuredStudentProfileId = userRow?.studentProfile?.id;
    if (!ensuredStudentProfileId && isFinalViolation) {
      const createdSp = await prisma.studentProfile.upsert({
        where: { userId },
        update: {},
        create: {
          userId,
          registrationNumber: userRow?.registrationNumber || userId.slice(0, 12).toUpperCase(),
        },
        select: { id: true },
      });
      ensuredStudentProfileId = createdSp.id;
    }

    try {
      await prisma.$transaction([
        prisma.auditLog.create({
          data: {
            actorId: userId,
            action: "PRACTICE_VIOLATION",
            resource: "PracticeSession",
            resourceId: policy.sessionId,
            details: {
              type: normalized.label,
              dbType: normalized.dbType,
              description: fullDescription,
              violationNumber: nextCount,
            },
          },
        }),
        ...(ensuredStudentProfileId && isFinalViolation
          ? [
              prisma.violation.create({
                data: {
                  studentId: ensuredStudentProfileId,
                  attemptId: policy.sessionId,
                  eventId,
                  type: normalized.dbType,
                  severity: "HIGH",
                  reviewStatus: "PENDING",
                  actionTaken: "SESSION_LOCKED",
                  description: fullDescription,
                },
              }),
            ]
          : []),
      ]);
    } catch (err: any) {
      if (err?.code === "P2002") {
        return {
          deduplicated: true,
          violationCount: policy.violationCount,
          maxViolations: policy.maxViolations,
          isSuspended: policy.isSuspended,
          action: "IGNORED_DUPLICATE",
        };
      }
      throw err;
    }

    if (ensuredStudentProfileId && isFinalViolation) {
      void broadcastNewViolation(userId, ensuredStudentProfileId, policy, normalized.label, fullDescription);
    }

    return {
      deduplicated: false,
      violationCount: nextCount,
      maxViolations: policy.maxViolations,
      isSuspended: isFinalViolation,
      action: isFinalViolation ? "SUSPENDED" : nextCount >= policy.maxViolations - 1 ? "FINAL_WARNING" : "WARNING",
      formalReview: isFinalViolation,
    };
  }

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
  const isFinalViolation = shouldSuspend;
  const actionTaken = shouldSuspend
    ? "AUTO_SUBMITTED_AND_LOCKED"
    : nextCount >= policy.maxViolations - 1
    ? "FINAL_WARNING"
    : "WARNING";

  // Only the final (3rd) violation creates a formal Violation record for review.
  // First and second violations are warnings only — update counter but no formal review entry.
  const formalReviewData = isFinalViolation
    ? {
        type: normalized.dbType,
        description: fullDescription,
        severity: "HIGH",
        reviewStatus: "PENDING" as any,
        actionTaken,
        attemptId: policy.sessionId,
        eventId,
      }
    : null;

  if (policy.mode === "LAB" && policy.scheduleOrContestId) {
    await prisma.$transaction([
      ...(formalReviewData
        ? [prisma.violation.create({ data: { labScheduleId: policy.scheduleOrContestId, studentId: studentProfileId, ...formalReviewData } })]
        : []),
      prisma.labParticipant.update({
        where: { id: policy.sessionId },
        data: {
          violationCount: nextCount,
          ...(shouldSuspend
            ? {
                isSuspended: true,
                status: "COMPLETED",
                suspensionReason: `Exceeded maximum allowed assessment violations (${policy.maxViolations})`,
                suspensionAt: new Date(),
                autoSubmittedAt: new Date(),
              }
            : {}),
        },
      }),
    ]);
  } else if (policy.mode === "CONTEST" && policy.scheduleOrContestId) {
    const isContestReg = await prisma.contestRegistration.findUnique({
      where: { id: policy.sessionId },
      select: { id: true },
    });
    if (isContestReg) {
      await prisma.$transaction([
        ...(formalReviewData
          ? [prisma.violation.create({ data: { contestId: policy.scheduleOrContestId, studentId: studentProfileId, ...formalReviewData } })]
          : []),
        prisma.contestRegistration.update({
          where: { id: policy.sessionId },
          data: {
            violationCount: nextCount,
            ...(shouldSuspend
              ? {
                  isSuspended: true,
                  suspensionReason: `Exceeded maximum allowed contest violations (${policy.maxViolations})`,
                  suspensionAt: new Date(),
                  autoSubmittedAt: new Date(),
                }
              : {}),
          },
        }),
      ]);
    } else {
      await prisma.$transaction([
        ...(formalReviewData
          ? [prisma.violation.create({ data: { contestId: policy.scheduleOrContestId, studentId: studentProfileId, ...formalReviewData } })]
          : []),
        prisma.battleParticipant.update({
          where: { id: policy.sessionId },
          data: {
            violationCount: nextCount,
            ...(shouldSuspend
              ? {
                  isSuspended: true,
                  suspensionReason: `Exceeded maximum allowed battle violations (${policy.maxViolations})`,
                  suspensionAt: new Date(),
                  autoSubmittedAt: new Date(),
                }
              : {}),
          },
        }),
      ]);
    }
  }

  // Notify Faculty / HOD and the student only for the formal (3rd) violation.
  if (formalReviewData) {
    void broadcastNewViolation(userId, studentProfileId, policy, input.type, input.description);
  }

  let autoSubmissionId: string | null = null;
  if (shouldSuspend && !policy.autoSubmittedAt) {
    autoSubmissionId = await performAutoSubmission({
      userId,
      policy,
      code: input.code,
      language: input.language,
      problemId: input.problemId,
      reason: `Auto-submitted after ${nextCount} confirmed violations`,
    });
  }

  return {
    deduplicated: false,
    violationCount: nextCount,
    maxViolations: policy.maxViolations,
    isSuspended: shouldSuspend,
    autoSubmissionId,
    action: shouldSuspend ? "SUSPENDED" : nextCount >= policy.maxViolations - 1 ? "FINAL_WARNING" : "WARNING",
    formalReview: isFinalViolation,
  };
}

export async function reviewViolationRecord(
  violationId: string,
  actorId: string,
  input: { action: "DISMISS" | "CONFIRM"; notes?: string }
) {
  if (!input.notes?.trim()) {
    throw new ApiError("Mandatory review reason is required.", 400);
  }

  const now = new Date();
  const reason = input.notes.trim();
  const nextStatus = input.action === "DISMISS" ? "DISMISSED" : "CONFIRMED";
  let studentUserId: string | undefined;

  const updated = await prisma.$transaction(async (tx) => {
    const v = await tx.violation.findUnique({
      where: { id: violationId },
      include: {
        student: { select: { id: true, userId: true, user: { select: { registrationNumber: true } } } },
        labSchedule: { select: { subject: { select: { code: true } } } },
      },
    });
    if (!v) throw new ApiError("Violation not found", 404);
    if (v.reviewStatus !== "PENDING") {
      throw new ApiError(`Violation decision already finalized (${v.reviewStatus}).`, 409);
    }

    if (v.student?.user?.registrationNumber) {
      const actor = await tx.user.findUnique({
        where: { id: actorId },
        select: {
          email: true,
          fullName: true,
          registrationNumber: true,
          facultyProfile: { select: { employeeId: true } },
        },
      });
      const facultyOr: any[] = [];
      if (actor?.email) {
        facultyOr.push({ email: { equals: actor.email, mode: "insensitive" } });
        const prefix = actor.email.split("@")[0];
        if (prefix) facultyOr.push({ email: { startsWith: `${prefix}@`, mode: "insensitive" } });
      }
      if (actor?.facultyProfile?.employeeId) {
        facultyOr.push({ employeeId: { equals: actor.facultyProfile.employeeId, mode: "insensitive" } });
      }
      if (actor?.registrationNumber) {
        facultyOr.push({ employeeId: { equals: actor.registrationNumber, mode: "insensitive" } });
      }
      const assigned = facultyOr.length
        ? await tx.labAllocation.findFirst({
            where: {
              isActive: true,
              ...(v.labSchedule?.subject?.code ? { subjectCode: v.labSchedule.subject.code } : {}),
              student: { registrationNumber: v.student.user.registrationNumber },
              faculty: { OR: facultyOr },
            },
            select: { id: true },
          })
        : null;
      if (!assigned) {
        throw new ApiError("Faculty is not authorized to review this violation.", 403);
      }
    }

    const saved = await tx.violation.update({
      where: { id: violationId },
      data: {
        reviewStatus: nextStatus as any,
        reviewedBy: actorId,
        reviewedAt: now,
        reviewNotes: reason,
      },
    });

    studentUserId = v.student?.userId;

    if (input.action === "CONFIRM" && studentUserId) {
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      await tx.platformSettings.upsert({
        where: { key: `suspension:${studentUserId}` },
        create: {
          key: `suspension:${studentUserId}`,
          value: {
            violationId,
            approvedBy: actorId,
            reason,
            suspendedAt: now.toISOString(),
            expiresAt: expiresAt.toISOString(),
          },
          updatedBy: actorId,
        },
        update: {
          value: {
            violationId,
            approvedBy: actorId,
            reason,
            suspendedAt: now.toISOString(),
            expiresAt: expiresAt.toISOString(),
          },
          updatedBy: actorId,
        },
      });
      await tx.user.update({
        where: { id: studentUserId },
        data: {
          isSuspended: true,
          suspendedAt: now,
          suspendedBy: actorId,
          suspensionReason: reason,
        },
      });
      // Authoritative suspension record (used by LAB/CONSESSION enforcement and audit).
      if (v.labScheduleId) {
        await tx.suspension.create({
          data: {
            labScheduleId: v.labScheduleId,
            studentId: v.studentId,
            reason,
            suspendedBy: actorId,
            suspendedAt: now,
            isActive: true,
          },
        });
      }
      await tx.notification.create({
        data: {
          userId: studentUserId,
          type: "WARNING",
          title: "Violation Approved — 24h Compiler Suspension",
          content: `Your violation was approved (${reason}). Compiler access will automatically resume after ${expiresAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST.`,
          link: "/student/compiler",
        },
      });
    }

    if (input.action === "DISMISS") {
      if (v.labScheduleId) {
        await tx.labParticipant.updateMany({
          where: { labScheduleId: v.labScheduleId, studentId: v.studentId },
          data: { isSuspended: false, violationCount: 0, suspensionReason: null, suspensionAt: null },
        });
      } else if (v.contestId && v.attemptId) {
        await tx.contestRegistration.updateMany({
          where: { id: v.attemptId },
          data: { isSuspended: false, violationCount: 0, suspensionReason: null, suspensionAt: null },
        });
        await tx.battleParticipant.updateMany({
          where: { id: v.attemptId },
          data: { isSuspended: false, violationCount: 0, suspensionReason: null, suspensionAt: null },
        });
      }
      if (studentUserId) {
        // Restore user suspension only if no other active 24h suspension exists
        const existingSusp = await tx.platformSettings.findUnique({
          where: { key: `suspension:${studentUserId}` },
        });
        const suspVal = (existingSusp?.value as any) || null;
        const otherActive =
          suspVal &&
          suspVal.violationId !== violationId &&
          suspVal.expiresAt &&
          new Date(suspVal.expiresAt) > now;
        if (!otherActive) {
          await tx.user.update({
            where: { id: studentUserId },
            data: { isSuspended: false, suspendedAt: null, suspendedBy: null, suspensionReason: null },
          });
        }
        await tx.auditLog.create({
          data: {
            actorId,
            action: "PRACTICE_SESSION_REACTIVATED",
            resource: "PracticeSession",
            resourceId: `practice-${studentUserId}`,
            details: { reason, violationId },
          },
        });
        await tx.notification.create({
          data: {
            userId: studentUserId,
            type: "INFO",
            title: "Violation Denied — Compiler Access Restored",
            content: `Your violation report was denied by faculty (${reason}). Your compiler access has been restored.`,
            link: "/student/compiler",
          },
        });
      }
    }

    await tx.auditLog.create({
      data: {
        actorId,
        action: input.action === "CONFIRM" ? "VIOLATION_APPROVED_24H" : "VIOLATION_DENIED",
        resource: "Violation",
        resourceId: violationId,
        details: { reason, studentUserId },
      },
    });

    return saved;
  });

  // Broadcast the review outcome to all connected portals (HOD, Faculty, Student) so
  // every client refreshes from the authoritative backend policy.
  try {
    const io = getIo();
    if (io) {
      io.emit("violation:reviewed", {
        violationId,
        action: input.action,
        reason,
        reviewedBy: actorId,
        reviewedAt: now,
        studentUserId,
      });
      io.emit("policy:updated", { source: "assessment-policy", updatedAt: now.toISOString() });
    }
  } catch {}

  return updated;
}

export async function reactivateLabSession(participantId: string, actorId: string, reason?: string) {
  if (participantId.startsWith("practice-")) {
    await prisma.auditLog.create({
      data: {
        actorId,
        action: "PRACTICE_SESSION_REACTIVATED",
        resource: "PracticeSession",
        resourceId: participantId,
        details: { reason: reason || "Authorized faculty/HOD reactivation" },
      },
    });
    return { id: participantId, isSuspended: false };
  }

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
      details: { reason: reason || "Reactivated by faculty/HOD" },
    },
  });

  return updated;
}

export async function suspendLabSession(participantId: string, actorId: string, reason: string) {
  const updated = await prisma.labParticipant.update({
    where: { id: participantId },
    data: {
      isSuspended: true,
      suspensionReason: reason || "Suspended by faculty/HOD",
      suspensionAt: new Date(),
    },
  });

  await prisma.auditLog.create({
    data: {
      actorId,
      action: "LAB_SESSION_SUSPENDED",
      resource: "LabParticipant",
      resourceId: participantId,
      details: { reason },
    },
  });

  return updated;
}
