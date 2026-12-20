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

const SUSPENSION_DURATION_HOURS = 24;

// Tracks browser fullscreen state per user for enforcement of mandatory fullscreen.
// Key: userId, Value: { entered, enteredAt, exitedAt }
const userFullscreenState = new Map<string, { entered: boolean; enteredAt?: Date; exitedAt?: Date }>();

export function getFullscreenState(userId: string): { entered: boolean; enteredAt?: Date; exitedAt?: Date } {
  return userFullscreenState.get(userId) || { entered: false };
}

/**
 * Records the browser fullscreen state for a user, broadcasts it via Socket.IO,
 * and records a violation if fullscreen is exited during an active anti-cheating assessment.
 * Fullscreen state changes are deduped via the existing grace window.
 */
export async function recordFullscreenState(
  userId: string,
  input: { entered: boolean; mode?: AssessmentMode; sessionId?: string | null; problemId?: string; code?: string; language?: string }
) {
  const [policy, thresholds] = await Promise.all([
    getActiveAssessmentPolicy(userId),
    getAssessmentThresholds(),
  ]);

  // Dedupe rapid fullscreen events within grace window (shared with visibilitychange/blur dedupe)
  const dedupeKey = `${userId}:fullscreen`;
  const lastAt = recentViolationWindow.get(dedupeKey);
  if (lastAt && Date.now() - lastAt < thresholds.gracePeriodMs) {
    return { deduplicated: true, entered: input.entered };
  }
  recentViolationWindow.set(dedupeKey, Date.now());

  const now = new Date();
  const prev = userFullscreenState.get(userId);
  const state = {
    entered: input.entered,
    enteredAt: input.entered ? now : (prev?.enteredAt),
    exitedAt: !input.entered ? now : (prev?.exitedAt),
  };
  userFullscreenState.set(userId, state);

  // Broadcast fullscreen state change via Socket.IO to all connected portals
  try {
    const io = getIo();
    if (io) {
      const payload = {
        userId,
        entered: input.entered,
        mode: policy.mode,
        sessionId: policy.sessionId,
        timestamp: now.toISOString(),
      };
      io.emit("fullscreen:state", payload);
      if (input.entered) {
        io.emit("fullscreen:enter", payload);
      } else {
        io.emit("fullscreen:exit", payload);
      }
    }
  } catch {}

  // If exiting fullscreen during an active restricted assessment, record a violation
  if (!input.entered && policy.antiCheatingEnabled && policy.sessionId && policy.mode !== "PRACTICE") {
    try {
      return await recordAssessmentViolation(userId, {
        eventId: `${dedupeKey}-${Date.now()}`,
        type: "FULLSCREEN_EXIT",
        description: "Browser fullscreen exited during assessment",
        code: input.code,
        language: input.language,
        problemId: input.problemId,
      });
    } catch (err) {
      // If violation tracking is disabled (e.g. unrestricted practice), just return state
      if ((err as any)?.statusCode === 400) {
        return { deduplicated: false, entered: false, action: "TRACKING_DISABLED" };
      }
      throw err;
    }
  }

  return { deduplicated: false, entered: input.entered };
}

function getDefaultMaxViolations(): number {
  const v = Number(env.MAX_ASSESSMENT_VIOLATIONS);
  return Number.isFinite(v) && v >= 1 && v <= 5 ? v : 3;
}

async function getAssessmentThresholds() {
  const row = await prisma.platformSettings
    .findUnique({ where: { key: "assessment_policy_config" } })
    .catch(() => null);
  const val = (row?.value as Record<string, any> | null) || {};
  const savedMax = Number(val.maxLabViolations || val.maxViolations || 0);
  const maxViolations = Number.isFinite(savedMax) && savedMax >= 1 && savedMax <= 5 ? savedMax : getDefaultMaxViolations();
  return {
    maxLabViolations: maxViolations,
    maxContestViolations: maxViolations,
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
          requireFullscreen: true,
          allowClipboard: true,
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
    practiceRequireFullscreen: true,
    practiceAllowClipboard: pVal.allowClipboard !== false,
    forcedFullscreen: true,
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
    Number.isFinite(v) ? Math.max(1, Math.min(5, v)) : current;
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
    requireFullscreen: true,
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
    io.emit("violation:recorded", {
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
    });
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
    const base: AssessmentPolicy = {
      mode: "LAB",
      sessionId: activeLabPart.id,
      scheduleOrContestId: activeLabPart.labSchedule.id,
      title: activeLabPart.labSchedule.subject?.name || activeLabPart.labSchedule.title,
      registrationNumber: user.registrationNumber || activeLabPart.registrationNumber,
      antiCheatingEnabled: true,
      maxViolations: thresholds.maxLabViolations,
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
      requireFullscreen: true,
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

  // 3. Check HOD-configurable Practice Mode anti-cheating setting
  const practiceSetting = await prisma.platformSettings
    .findUnique({ where: { key: "practice_anti_cheating" } })
    .catch(() => null);
  const pVal = (practiceSetting?.value as Record<string, any> | null) || null;
  if (pVal?.enabled) {
    const windowStart = new Date(Date.now() - 2 * 60 * 60 * 1000);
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
    const effectiveStart =
      latestReactivated && latestReactivated.createdAt > windowStart
        ? latestReactivated.createdAt
        : windowStart;

    const studentProfile = await prisma.studentProfile.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    const vCount = studentProfile
      ? await prisma.violation.count({
          where: {
            studentId: studentProfile.id,
            attemptId: sessionId,
            reviewStatus: { not: "DISMISSED" },
            createdAt: { gte: effectiveStart },
          },
        })
      : await prisma.auditLog.count({
          where: {
            actorId: user.id,
            action: "PRACTICE_VIOLATION",
            createdAt: { gte: effectiveStart },
          },
        });
    const maxV = thresholds.maxLabViolations;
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

    const suspVal = (suspSetting?.value as Record<string, any> | null) || null;
    let compilerAccessStatus: "ACTIVE" | "REVIEW_LOCKED" | "SUSPENDED" | "ACTIVE_AFTER_EXPIRY" = "ACTIVE";
    let suspensionStartAt: string | null = null;
    let suspensionExpiresAt: string | null = null;
    let activeSuspended = vCount >= maxV;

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
      requireFullscreen: true,
      allowClipboard: pVal.allowClipboard !== false,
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

  // Mandatory fullscreen enforcement: execution is disabled outside fullscreen
  // during any active restricted assessment (LAB, CONTEST, or strict PRACTICE).
  if (policy.antiCheatingEnabled && policy.sessionId && policy.mode !== "PRACTICE") {
    const fsState = getFullscreenState(userId);
    if (!fsState.entered) {
      throw new ApiError(
        "BROWSER FULLSCREEN REQUIRED — Please enter fullscreen mode before running or submitting code.",
        403
      );
    }
  }
}

export async function acquireAssessmentLease(userId: string, tabId?: string) {
  const policy = await getActiveAssessmentPolicy(userId);
  const token = `${tabId || "tab"}-${crypto.randomUUID().slice(0, 8)}`;
  if (!policy.sessionId || policy.mode === "PRACTICE") {
    return { leaseToken: token, conflictDetected: false, policy };
  }

  const now = new Date();
  const staleCutoff = new Date(Date.now() - 25_000);
  let conflictDetected = false;

  if (policy.mode === "LAB") {
    const existing = await prisma.labParticipant.findUnique({
      where: { id: policy.sessionId },
      select: { activeAttemptToken: true, lastHeartbeatAt: true },
    });
    if (
      existing?.activeAttemptToken &&
      existing.lastHeartbeatAt &&
      existing.lastHeartbeatAt > staleCutoff &&
      tabId &&
      !existing.activeAttemptToken.startsWith(`${tabId}-`)
    ) {
      conflictDetected = true;
    }
    await prisma.labParticipant.update({
      where: { id: policy.sessionId },
      data: {
        activeAttemptToken: token,
        lastHeartbeatAt: now,
        lastActivityAt: now,
        isOnline: true,
      },
    });
  } else if (policy.mode === "CONTEST") {
    const existing = await prisma.contestRegistration.findUnique({
      where: { id: policy.sessionId },
      select: { activeAttemptToken: true, lastHeartbeatAt: true },
    });
    if (
      existing?.activeAttemptToken &&
      existing.lastHeartbeatAt &&
      existing.lastHeartbeatAt > staleCutoff &&
      tabId &&
      !existing.activeAttemptToken.startsWith(`${tabId}-`)
    ) {
      conflictDetected = true;
    }
    await prisma.contestRegistration.update({
      where: { id: policy.sessionId },
      data: {
        activeAttemptToken: token,
        lastHeartbeatAt: now,
      },
    });
  }

  return { leaseToken: token, conflictDetected, policy };
}

export async function heartbeatAssessmentLease(
  userId: string,
  leaseToken?: string,
  _activity?: "CODING" | "EXECUTING" | "IDLE"
) {
  const policy = await getActiveAssessmentPolicy(userId);
  if (!policy.sessionId || policy.mode === "PRACTICE") {
    return { valid: true, policy };
  }
  const now = new Date();
  if (policy.mode === "LAB") {
    const part = await prisma.labParticipant.findUnique({
      where: { id: policy.sessionId },
      select: { activeAttemptToken: true },
    });
    if (leaseToken && part?.activeAttemptToken && part.activeAttemptToken !== leaseToken) {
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
    if (leaseToken && reg?.activeAttemptToken && reg.activeAttemptToken !== leaseToken) {
      return { valid: false, displaced: true, policy };
    }
    await prisma.contestRegistration.update({
      where: { id: policy.sessionId },
      data: { lastHeartbeatAt: now },
    });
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

  // Deduplicate rapid browser visibility + blur + fullscreen events within grace window
  const dedupeKey = `${userId}:${policy.sessionId}`;
  const lastAt = recentViolationWindow.get(dedupeKey);
  if (lastAt && Date.now() - lastAt < thresholds.gracePeriodMs) {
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
    const nextCount = policy.violationCount + 1;
    const isSuspended = nextCount >= policy.maxViolations;
    const eventId = input.eventId || `${dedupeKey}-${Date.now()}`;
    const userRow = await prisma.user.findUnique({
      where: { id: userId },
      select: { studentProfile: { select: { id: true } } },
    });

    await prisma.auditLog.create({
      data: {
        actorId: userId,
        action: "PRACTICE_VIOLATION",
        resource: "PracticeSession",
        resourceId: policy.sessionId,
        details: { type: input.type || "TAB_SWITCH", description: input.description || "Strict practice violation" },
      },
    });

    if (userRow?.studentProfile?.id) {
      await prisma.violation.upsert({
        where: { eventId },
        create: {
          studentId: userRow.studentProfile.id,
          attemptId: policy.sessionId,
          eventId,
          type: (input.type || "TAB_SWITCH") as any,
          severity: isSuspended ? "HIGH" : "MEDIUM",
          reviewStatus: "PENDING",
          actionTaken: isSuspended ? "SESSION_LOCKED" : nextCount >= policy.maxViolations - 1 ? "FINAL_WARNING" : "WARNING",
          description: input.description || "Strict practice violation",
        },
        update: {},
      });
    }

    // Notify Faculty / HOD and the student of the new reviewable violation.
    void broadcastNewViolation(userId, userRow?.studentProfile?.id, policy, input.type, input.description);

    return {
      deduplicated: false,
      violationCount: nextCount,
      maxViolations: policy.maxViolations,
      isSuspended,
      action: isSuspended ? "SUSPENDED" : nextCount >= policy.maxViolations - 1 ? "FINAL_WARNING" : "WARNING",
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
  const actionTaken = shouldSuspend
    ? "AUTO_SUBMITTED_AND_LOCKED"
    : nextCount >= policy.maxViolations - 1
    ? "FINAL_WARNING"
    : "WARNING";

  if (policy.mode === "LAB" && policy.scheduleOrContestId) {
    await prisma.$transaction([
      prisma.violation.create({
        data: {
          labScheduleId: policy.scheduleOrContestId,
          studentId: studentProfileId,
          type: (input.type as any) || "TAB_SWITCH",
          description: input.description || "Tab switch / focus loss detected",
          severity: shouldSuspend ? "HIGH" : nextCount === 2 ? "MEDIUM" : "LOW",
          eventId,
          actionTaken,
          attemptId: policy.sessionId,
        },
      }),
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
    await prisma.$transaction([
      prisma.violation.create({
        data: {
          contestId: policy.scheduleOrContestId,
          studentId: studentProfileId,
          type: (input.type as any) || "TAB_SWITCH",
          description: input.description || "Contest tab switch / focus loss detected",
          severity: shouldSuspend ? "HIGH" : nextCount === 2 ? "MEDIUM" : "LOW",
          eventId,
          actionTaken,
          attemptId: policy.sessionId,
        },
      }),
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
  }

  // Notify Faculty / HOD and the student of the new reviewable violation.
  void broadcastNewViolation(userId, studentProfileId, policy, input.type, input.description);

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
    action: shouldSuspend
      ? "SUSPENDED"
      : nextCount >= policy.maxViolations - 1
      ? "FINAL_WARNING"
      : "WARNING",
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
      include: { student: { select: { userId: true } } },
    });
    if (!v) throw new ApiError("Violation not found", 404);
    if (v.reviewStatus !== "PENDING") {
      throw new ApiError(`Violation decision already finalized (${v.reviewStatus}).`, 409);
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
