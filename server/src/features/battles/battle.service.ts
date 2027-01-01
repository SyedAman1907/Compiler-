import crypto from "crypto";
import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { Prisma, BattleStatus, BattleType, MatchmakingStatus, RatingDivision } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";
import {
  getOrCreateUserRating,
  updateRatingAfterBattle,
  getRatingHistory,
  getLeaderboard,
} from "@/features/rating/rating.service";
import { enqueueSubmissionProcessing, getIo } from "@/services/submission.service";
import { addBattleJob } from "@/queues/connection";
import { logger } from "@/lib/logger";
import { selectQuestionsForCompetition } from "@/services/communityQuestion.service";
import { invalidateCachePrefix } from "@/lib/cache";
import { assertAssessmentNotLocked } from "@/services/assessmentPolicy.service";

function generateSharedInvitationCode(prefix = "BTL"): string {
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, "").slice(0, 3).toUpperCase() || "BTL";
  const rand = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `${cleanPrefix}-${rand}`;
}

function emitBattleUpdate(battleId: string, event = "battle:updated", payload: any = {}) {
  try {
    const io = getIo();
    if (io) {
      io.to(`battle:${battleId}`).emit(event, { battleId, ...payload, timestamp: new Date().toISOString() });
    }
  } catch {}
}

export async function createBattle(data: {
  title: string;
  description?: string;
  type: BattleType;
  difficulty?: string;
  problemId?: string;
  timeLimitMinutes?: number;
  maxPlayers?: number;
  isPrivate?: boolean;
  invitationCode?: string;
}, creatorId: string) {
  const slug = data.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") + "-" + Date.now().toString(36);
  const invitationCode = (data.invitationCode || generateSharedInvitationCode("BTL")).trim().toUpperCase();
  const maxParticipants =
    data.type === BattleType.DUEL_1V1 ? 2 : Math.max(2, Math.min(8, data.maxPlayers || 4));

  const battle = await prisma.$transaction(async (tx) => {
    const created = await tx.codingBattle.create({
      data: {
        title: data.title,
        slug,
        description: data.description,
        type: data.type,
        difficulty: data.difficulty || "MEDIUM",
        status: BattleStatus.WAITING,
        creatorId,
        problemId: data.problemId || null,
        timeLimitMinutes: data.timeLimitMinutes ?? 30,
        maxParticipants,
        isPrivate: data.isPrivate ?? false,
        invitationCode,
      },
      include: {
        creator: { select: { id: true, fullName: true, registrationNumber: true } },
      },
    });

    // Atomically register creator as Team A's first participant (leader)
    await tx.battleParticipant.create({
      data: {
        battleId: created.id,
        userId: creatorId,
        team: "A",
        isReady: false,
        score: 0,
        problemsSolved: 0,
        totalPenalty: 0,
      },
    });

    return tx.codingBattle.findUnique({
      where: { id: created.id },
      include: {
        creator: { select: { id: true, fullName: true, registrationNumber: true } },
        participants: {
          include: { user: { select: { id: true, fullName: true, registrationNumber: true, section: true } } },
          orderBy: { joinedAt: "asc" },
        },
        _count: { select: { participants: true } },
      },
    });
  });

  logger.info("[Battle] Created with creator in Team A", { battleId: battle?.id, type: data.type, invitationCode, creatorId });
  return battle!;
}

export async function createTeam(data: {
  title: string;
  description?: string;
  type: BattleType;
  difficulty: string;
  timeLimitMinutes?: number;
  maxPlayers?: number;
  teamName: string;
}, creatorId: string) {
  const maxPlayers = Math.max(2, Math.min(8, data.maxPlayers || 4));
  const battle = await createBattle(
    {
      title: data.title,
      description: data.description || `${data.teamName} Battle`,
      type: data.type,
      difficulty: data.difficulty,
      timeLimitMinutes: data.timeLimitMinutes ?? 30,
      maxPlayers,
      isPrivate: true,
      invitationCode: generateSharedInvitationCode(data.teamName),
    },
    creatorId
  );

  return { battle, invitationCode: battle.invitationCode };
}

/**
 * Shared invitation code join with atomic FCFS Team A -> Team B allocation.
 * Prevents overbooking, duplicate joins, and joining non-WAITING battles.
 */
export async function joinByInvitationCode(
  invitationCode: string,
  userId: string,
  preferredTeam?: "A" | "B"
) {
  const normalizedCode = (invitationCode || "").trim().toUpperCase();
  if (!normalizedCode) throw new ApiError("Invitation code is required", 400);

  const result = await prisma.$transaction(
    async (tx) => {
      const battle = await tx.codingBattle.findFirst({
        where: { invitationCode: { equals: normalizedCode, mode: "insensitive" } },
        include: { participants: { orderBy: { joinedAt: "asc" } } },
      });
      if (!battle) throw new ApiError("Invalid battle invitation code", 404);
      if (battle.status !== BattleStatus.WAITING) {
        throw new ApiError(`Battle is ${battle.status.toLowerCase()} and no longer accepting participants`, 400);
      }
      if (battle.participants.some((p) => p.userId === userId)) {
        throw new ApiError("You have already joined this battle", 409);
      }

      const maxParticipants = Math.max(2, battle.maxParticipants || 2);
      if (battle.participants.length >= maxParticipants) {
        throw new ApiError("Battle lobby is already full", 400);
      }

      const teamCap = Math.ceil(maxParticipants / 2);
      const teamACount = battle.participants.filter((p) => p.team === "A").length;
      const teamBCount = battle.participants.filter((p) => p.team === "B").length;

      let assignedTeam: "A" | "B";
      if (preferredTeam === "A") {
        if (teamACount >= teamCap) throw new ApiError("Team Alpha is already full", 400);
        assignedTeam = "A";
      } else if (preferredTeam === "B") {
        if (teamBCount >= teamCap) throw new ApiError("Team Bravo is already full", 400);
        assignedTeam = "B";
      } else {
        assignedTeam = teamACount < teamCap ? "A" : "B";
      }

      const participant = await tx.battleParticipant.create({
        data: {
          battleId: battle.id,
          userId,
          team: assignedTeam,
          isReady: false,
          score: 0,
          problemsSolved: 0,
          totalPenalty: 0,
        },
      });

      return {
        battleId: battle.id,
        battleTitle: battle.title,
        invitationCode: battle.invitationCode,
        team: assignedTeam,
        participantId: participant.id,
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
  );

  emitBattleUpdate(result.battleId, "battle:updated", { action: "joined", userId, team: result.team });
  return result;
}

export async function joinTeam(invitationCode: string, userId: string, preferredTeam?: "A" | "B") {
  return joinByInvitationCode(invitationCode, userId, preferredTeam);
}

export async function joinBattle(battleId: string, userId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    select: { invitationCode: true, status: true },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  if (battle.invitationCode) {
    return joinByInvitationCode(battle.invitationCode, userId);
  }
  throw new ApiError("Battle requires an invitation code", 400);
}

export async function toggleReady(battleId: string, userId: string, ready: boolean) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    select: { id: true, status: true },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  if (battle.status !== BattleStatus.WAITING) {
    throw new ApiError("Cannot change readiness after battle starts", 400);
  }
  const participant = await prisma.battleParticipant.findUnique({
    where: { battleId_userId: { battleId, userId } },
  });
  if (!participant) throw new ApiError("You are not a participant in this battle", 403);

  const updated = await prisma.battleParticipant.update({
    where: { id: participant.id },
    data: { isReady: ready },
  });
  emitBattleUpdate(battleId, "battle:updated", { action: "ready", userId, isReady: ready });
  return { ready: updated.isReady };
}

export async function moveParticipantTeam(
  battleId: string,
  actorUserId: string,
  targetUserId: string,
  targetTeam: "A" | "B"
) {
  const result = await prisma.$transaction(async (tx) => {
    const battle = await tx.codingBattle.findUnique({
      where: { id: battleId },
      include: { participants: true },
    });
    if (!battle) throw new ApiError("Battle not found", 404);
    if (battle.creatorId !== actorUserId) {
      throw new ApiError("Only the battle leader can rearrange teams", 403);
    }
    if (battle.status !== BattleStatus.WAITING) {
      throw new ApiError("Teams cannot be modified after the battle starts", 400);
    }

    const participant = battle.participants.find((p) => p.userId === targetUserId);
    if (!participant) throw new ApiError("Participant not found in this lobby", 404);
    if (participant.team === targetTeam) return participant;

    const teamCap = Math.ceil((battle.maxParticipants || 2) / 2);
    const destCount = battle.participants.filter((p) => p.team === targetTeam).length;
    if (destCount >= teamCap) {
      throw new ApiError(`Team ${targetTeam} is already at capacity (${teamCap})`, 400);
    }

    return tx.battleParticipant.update({
      where: { id: participant.id },
      data: { team: targetTeam, isReady: false },
    });
  });

  emitBattleUpdate(battleId, "battle:updated", { action: "moved", targetUserId, targetTeam });
  return result;
}

export async function swapParticipants(
  battleId: string,
  actorUserId: string,
  userAId: string,
  userBId: string
) {
  if (userAId === userBId) throw new ApiError("Cannot swap a participant with themselves", 400);
  await prisma.$transaction(async (tx) => {
    const battle = await tx.codingBattle.findUnique({
      where: { id: battleId },
      include: { participants: true },
    });
    if (!battle) throw new ApiError("Battle not found", 404);
    if (battle.creatorId !== actorUserId) {
      throw new ApiError("Only the battle leader can swap participants", 403);
    }
    if (battle.status !== BattleStatus.WAITING) {
      throw new ApiError("Teams cannot be modified after the battle starts", 400);
    }

    const pA = battle.participants.find((p) => p.userId === userAId);
    const pB = battle.participants.find((p) => p.userId === userBId);
    if (!pA || !pB) throw new ApiError("Both participants must belong to this battle", 404);

    await tx.battleParticipant.update({
      where: { id: pA.id },
      data: { team: pB.team, isReady: false },
    });
    await tx.battleParticipant.update({
      where: { id: pB.id },
      data: { team: pA.team, isReady: false },
    });
  });

  emitBattleUpdate(battleId, "battle:updated", { action: "swapped", userAId, userBId });
  return { swapped: true };
}

export async function removeParticipant(battleId: string, actorUserId: string, targetUserId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    select: { id: true, creatorId: true, status: true },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  if (battle.creatorId !== actorUserId) {
    throw new ApiError("Only the battle leader can remove participants", 403);
  }
  if (battle.status !== BattleStatus.WAITING) {
    throw new ApiError("Cannot remove participants after battle starts", 400);
  }
  if (targetUserId === actorUserId) {
    throw new ApiError("Leader cannot remove themselves; use Leave or Cancel Battle", 400);
  }
  await prisma.battleParticipant.deleteMany({ where: { battleId, userId: targetUserId } });
  emitBattleUpdate(battleId, "battle:updated", { action: "removed", targetUserId });
  return { removed: true };
}

export async function cancelBattle(battleId: string, actorUserId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    select: { id: true, creatorId: true, status: true },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  if (battle.creatorId !== actorUserId) {
    throw new ApiError("Only the battle leader can cancel the lobby", 403);
  }
  if (battle.status !== BattleStatus.WAITING) {
    throw new ApiError("Only waiting lobbies can be cancelled", 400);
  }
  const updated = await prisma.codingBattle.update({
    where: { id: battleId },
    data: { status: BattleStatus.CANCELLED, endedAt: new Date() },
  });
  emitBattleUpdate(battleId, "battle:updated", { action: "cancelled" });
  return updated;
}

export async function startBattle(battleId: string, actorUserId: string) {
  const started = await prisma.$transaction(async (tx) => {
    const battle = await tx.codingBattle.findUnique({
      where: { id: battleId },
      include: { participants: true, battleQuestions: true },
    });
    if (!battle) throw new ApiError("Battle not found", 404);
    if (battle.creatorId !== actorUserId) {
      throw new ApiError("Only the battle leader can start the battle", 403);
    }
    if (battle.status !== BattleStatus.WAITING) {
      throw new ApiError("Battle has already started or ended", 400);
    }

    const maxParticipants = Math.max(2, battle.maxParticipants || 2);
    if (battle.participants.length < maxParticipants) {
      throw new ApiError(`Both teams must be full (${battle.participants.length}/${maxParticipants}) before starting`, 400);
    }
    const notReady = battle.participants.filter((p) => !p.isReady);
    if (notReady.length > 0) {
      throw new ApiError("All participants must be ready before starting", 400);
    }

    const participantUserIds = battle.participants.map((p) => p.userId);
    const teamACount = battle.participants.filter((p) => (p.team || "A") === "A").length;
    const teamBCount = battle.participants.filter((p) => p.team === "B").length;
    if (teamACount === 0 || teamBCount === 0) {
      throw new ApiError("Both Team Alpha and Team Bravo must have at least one participant before starting", 400);
    }

    const validUsersCount = await tx.user.count({
      where: { id: { in: participantUserIds }, deletedAt: null },
    });
    if (validUsersCount !== participantUserIds.length) {
      throw new ApiError("One or more participant accounts could not be verified", 400);
    }

    const questions =
      battle.battleQuestions.length === 0
        ? await selectQuestionsForCompetition({
            mode: "BATTLE",
            count: 3,
            difficulty: battle.difficulty,
            participantUserIds,
          })
        : [];

    if (battle.battleQuestions.length === 0 && questions.length === 0) {
      throw new ApiError("No eligible battle questions are available to start this battle", 400);
    }

    const now = new Date();
    const totalMinutes = battle.timeLimitMinutes || 30;

    if (battle.battleQuestions.length === 0 && questions.length > 0) {
      await tx.battleQuestion.createMany({
        data: questions.map((q, idx) => ({
          battleId,
          questionId: q.id,
          orderIndex: idx,
          marks: Math.round(Number(q.maxMarks ?? 10)) || 10,
          difficulty: q.difficulty || "MEDIUM",
          // Unified assessment duration: every question shares the single battle deadline.
          durationMinutes: totalMinutes,
          status: idx === 0 ? "ACTIVE" : "PENDING",
          startedAt: now,
        })),
      });
    }

    return tx.codingBattle.update({
      where: { id: battleId },
      data: { status: BattleStatus.STARTED, startedAt: now },
    });
  });

  emitBattleUpdate(battleId, "battle:started", { startedAt: started.startedAt });
  return started;
}

export async function getBattleQuestions(battleId: string, userId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: {
      participants: { where: { userId }, select: { id: true, team: true } },
      battleQuestions: {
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
              maxMarks: true,
              supportedLanguages: true,
              testCases: {
                where: { isHidden: false },
                select: { id: true, input: true, expectedOutput: true, isSample: true },
                orderBy: { orderIndex: "asc" },
              },
            },
          },
        },
        orderBy: { orderIndex: "asc" },
      },
    },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  if (battle.participants.length === 0 && battle.creatorId !== userId) {
    throw new ApiError("Not a participant in this battle", 403);
  }

  const now = Date.now();
  const myParticipant = battle.participants[0];
  const team = myParticipant?.team || "A";
  const mySolvedIds = new Set<string>();
  if (myParticipant?.id) {
    const acceptedSubs = await prisma.battleSubmission.findMany({
      where: {
        battleId,
        participantId: myParticipant.id,
        status: "ACCEPTED",
      },
      select: { problemId: true },
    });
    for (const s of acceptedSubs) mySolvedIds.add(s.problemId);
  }
  // Deterministic team-specific order so opposing teams receive identical question sets in different order
  const ordered =
    team === "B" && battle.battleQuestions.length > 1
      ? [...battle.battleQuestions].reverse()
      : battle.battleQuestions;

  const battleEndsAt = battle.startedAt
    ? new Date(new Date(battle.startedAt).getTime() + (battle.timeLimitMinutes || 30) * 60_000).toISOString()
    : null;
  const fullParticipant = myParticipant?.id
    ? await prisma.battleParticipant.findUnique({
        where: { id: myParticipant.id },
        select: { autoSubmittedAt: true, score: true, problemsSolved: true },
      })
    : null;

  const questions = ordered.map((bq, idx) => ({
    id: bq.id,
    questionId: bq.questionId,
    orderIndex: idx,
    title: bq.question.title,
    description: bq.question.description,
    inputFormat: bq.question.inputFormat,
    outputFormat: bq.question.outputFormat,
    constraints: bq.question.constraints,
    difficulty: bq.question.difficulty,
    battlePoints: bq.marks > 0 ? bq.marks : Number(bq.question.maxMarks ?? 10),
    supportedLanguages: bq.question.supportedLanguages,
    examples: bq.question.testCases,
    // Unified server-authoritative deadline across the entire battle (no split question timers)
    startsAt: battle.startedAt ? new Date(battle.startedAt).toISOString() : bq.startedAt,
    endsAt: battleEndsAt,
    isCurrent: !mySolvedIds.has(bq.questionId),
    isCompleted: mySolvedIds.has(bq.questionId),
  }));

  const participantCompleted = Boolean(
    fullParticipant?.autoSubmittedAt || (questions.length > 0 && mySolvedIds.size >= questions.length)
  );

  return {
    questions,
    battleEndsAt,
    serverTime: new Date().toISOString(),
    totalQuestions: questions.length,
    solvedCount: mySolvedIds.size,
    participantCompleted,
    participantCompletedAt: fullParticipant?.autoSubmittedAt?.toISOString() || null,
  };
}

export async function getBattleScoreboard(battleId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: {
      participants: {
        include: {
          user: { select: { id: true, fullName: true, registrationNumber: true } },
          submissions: {
            orderBy: { submittedAt: "desc" },
            select: { status: true, submittedAt: true, score: true, passedTestCases: true, totalTestCases: true },
            take: 10,
          },
        },
        orderBy: [{ score: "desc" }, { problemsSolved: "desc" }, { totalPenalty: "asc" }, { joinedAt: "asc" }],
      },
    },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  const battleEndsAt = battle.startedAt
    ? new Date(new Date(battle.startedAt).getTime() + (battle.timeLimitMinutes || 30) * 60_000).toISOString()
    : null;
  const totalQuestions = await prisma.battleQuestion.count({ where: { battleId } });
  const isExpired = battleEndsAt ? Date.now() >= Date.parse(battleEndsAt) : false;
  const startMs = battle.startedAt ? new Date(battle.startedAt).getTime() : null;

  const ranked = battle.participants.map((p, idx) => {
    const latestSub = p.submissions?.[0] || null;
    const finishedAll = Boolean(p.autoSubmittedAt || (totalQuestions > 0 && p.problemsSolved >= totalQuestions));
    const completionStatus = finishedAll
      ? "COMPLETED"
      : battle.status === BattleStatus.COMPLETED || isExpired
      ? "TIME_EXPIRED"
      : latestSub?.status === "QUEUED"
      ? "EVALUATING"
      : "CODING";
    const timeTakenMs =
      finishedAll && p.autoSubmittedAt && startMs
        ? Math.max(0, new Date(p.autoSubmittedAt).getTime() - startMs)
        : p.totalPenalty ?? 0;

    return {
      id: p.id,
      participantId: p.id,
      battleId: p.battleId,
      userId: p.userId,
      fullName: p.user?.fullName || "Participant",
      registrationNumber: p.user?.registrationNumber || "-",
      user: p.user,
      team: p.team || "A",
      score: p.score ?? 0,
      problemsSolved: p.problemsSolved ?? 0,
      totalQuestions,
      totalPenalty: p.totalPenalty ?? 0,
      timeTakenMs,
      completionStatus,
      autoSubmittedAt: p.autoSubmittedAt?.toISOString() || null,
      isWinner: p.isWinner,
      isReady: p.isReady,
      isSuspended: p.isSuspended ?? false,
      violationCount: p.violationCount ?? 0,
      lastSubmissionStatus: latestSub?.status || "NO_SUBMISSION",
      lastSubmittedAt: latestSub?.submittedAt || null,
      rank: idx + 1,
    };
  });
  const teamAScore = ranked.filter((p) => p.team === "A").reduce((s, p) => s + p.score, 0);
  const teamBScore = ranked.filter((p) => p.team === "B").reduce((s, p) => s + p.score, 0);
  return {
    battleId: battle.id,
    status: battle.status,
    totalQuestions,
    battleEndsAt,
    teamAScore,
    teamBScore,
    participants: ranked,
    serverTime: new Date().toISOString(),
  };
}

export async function getActiveBattles(userId: string) {
  return prisma.codingBattle.findMany({
    where: {
      status: { in: [BattleStatus.WAITING, BattleStatus.STARTED] },
      OR: [{ creatorId: userId }, { participants: { some: { userId } } }],
    },
    include: {
      creator: { select: { id: true, fullName: true, registrationNumber: true } },
      participants: { include: { user: { select: { id: true, fullName: true, registrationNumber: true } } } },
      _count: { select: { participants: true } },
    },
    orderBy: { updatedAt: "desc" },
  });
}

export async function leaveBattle(battleId: string, userId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: { participants: { orderBy: { joinedAt: "asc" } } },
  });
  if (!battle) throw new ApiError("Battle not found", 404);

  await prisma.battleParticipant.deleteMany({ where: { battleId, userId } });
  const remaining = battle.participants.filter((p) => p.userId !== userId);

  if (remaining.length === 0) {
    await prisma.codingBattle.update({
      where: { id: battleId },
      data: { status: BattleStatus.CANCELLED },
    });
  } else if (battle.creatorId === userId) {
    // Reassign leader to earliest remaining participant
    await prisma.codingBattle.update({
      where: { id: battleId },
      data: { creatorId: remaining[0].userId },
    });
  }

  emitBattleUpdate(battleId, "battle:updated", { action: "left", userId });
  return { message: "Left battle" };
}

export async function submitBattleSolution(
  battleId: string,
  userId: string,
  problemId: string,
  language: string,
  code: string,
  refs?: { battleQuestionId?: string; participantId?: string },
) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: {
      participants: { where: { userId } },
      battleQuestions: true,
    },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  if (battle.status !== BattleStatus.STARTED) {
    throw new ApiError("Battle is not active", 400);
  }
  if (battle.startedAt) {
    const deadlineMs = new Date(battle.startedAt).getTime() + (battle.timeLimitMinutes || 30) * 60_000;
    if (Date.now() >= deadlineMs) {
      await finalizeBattleIdempotent(battleId);
      throw new ApiError("Battle timer has expired; final results are being computed.", 400);
    }
  }

  const participant = battle.participants[0];
  if (!participant) throw new ApiError("Not a participant in this battle", 403);
  if (refs?.participantId && refs.participantId !== participant.id) {
    throw new ApiError("Participant reference does not match authenticated user", 403);
  }
  if (participant.autoSubmittedAt) {
    throw new ApiError("You have already completed all questions for this battle.", 400);
  }
  if (participant.isSuspended) {
    throw new ApiError("Execution is locked pending anti-cheating violation review.", 403);
  }
  await assertAssessmentNotLocked(userId);

  // Resolve and strictly validate the battle question / target Question or Problem record
  const matchedBattleQuestion = battle.battleQuestions.find((bq) =>
    refs?.battleQuestionId
      ? bq.id === refs.battleQuestionId
      : bq.questionId === problemId || bq.id === problemId
  );
  if (battle.battleQuestions.length > 0 && !matchedBattleQuestion) {
    throw new ApiError("Question does not belong to this active battle", 400);
  }
  const resolvedTargetId = matchedBattleQuestion ? matchedBattleQuestion.questionId : problemId;

  const [questionRow, problemRow] = await Promise.all([
    prisma.question.findUnique({ where: { id: resolvedTargetId }, select: { id: true } }),
    prisma.problem.findUnique({ where: { id: resolvedTargetId }, select: { id: true } }),
  ]);
  if (!questionRow && !problemRow) {
    throw new ApiError("Battle question record not found", 404);
  }

  // Create Submission (linked via _CodingBattleToSubmission M:N, NEVER contestId!)
  // and BattleSubmission atomically inside a transaction.
  const { submission, battleSubmission } = await prisma.$transaction(async (tx) => {
    const createdSub = await tx.submission.create({
      data: {
        userId,
        questionId: questionRow ? questionRow.id : null,
        problemId: problemRow ? problemRow.id : null,
        contestId: null,
        language: language as any,
        code,
        status: "QUEUED",
        score: 0,
        totalTestCases: 0,
        passedTestCases: 0,
        battles: { connect: { id: battleId } },
      },
    });

    const createdBattleSub = await tx.battleSubmission.create({
      data: {
        battleId,
        participantId: participant.id,
        problemId: resolvedTargetId,
        language: String(language),
        code,
        status: "QUEUED",
        score: 0,
        passedTestCases: 0,
        totalTestCases: 0,
      },
    });

    return { submission: createdSub, battleSubmission: createdBattleSub };
  });

  emitBattleUpdate(battleId, "battle:updated", {
    action: "submitted",
    userId,
    participantId: participant.id,
    status: "QUEUED",
  });

  await enqueueSubmissionProcessing({
    submissionId: submission.id,
    code,
    language: language as any,
    problemId: resolvedTargetId,
    userId,
    battleId,
    battleSubmissionId: battleSubmission.id,
  });

  return {
    submissionId: submission.id,
    battleSubmissionId: battleSubmission.id,
    participantId: participant.id,
    problemId: resolvedTargetId,
    battleQuestionId: matchedBattleQuestion?.id || null,
    status: "QUEUED",
  };
}

export async function completeBattle(battleId: string, results: { userId: string; score: number; problemsSolved: number; penalty: number }[]) {
  return prisma.$transaction(async (tx) => {
    for (const r of results) {
      await tx.battleParticipant.update({
        where: { battleId_userId: { battleId, userId: r.userId } },
        data: { score: r.score, problemsSolved: r.problemsSolved, totalPenalty: r.penalty },
      });
    }

    let winnerId: string | null = null;
    if (results.length === 2) {
      const [p1, p2] = results;
      if (p1.score > p2.score) winnerId = p1.userId;
      else if (p2.score > p1.score) winnerId = p2.userId;
    }

    const battle = await tx.codingBattle.update({
      where: { id: battleId },
      data: { status: BattleStatus.COMPLETED, endedAt: new Date(), winnerId },
    });

    const existingResult = await tx.battleResult.findFirst({
      where: { battleId },
      select: { id: true },
    });
    if (!existingResult) {
      await tx.battleResult.create({
        data: {
          battleId,
          winnerId,
          isDraw: !winnerId,
          participantAScore: results[0]?.score ?? 0,
          participantBScore: results[1]?.score ?? 0,
          participantAProblemsSolved: results[0]?.problemsSolved ?? 0,
          participantBProblemsSolved: results[1]?.problemsSolved ?? 0,
          battleDurationMs: battle.startedAt ? Math.max(0, Date.now() - new Date(battle.startedAt).getTime()) : null,
          completedAt: new Date(),
        },
      });
    }

    if (results.length === 2 && winnerId) {
      await tx.battleParticipant.updateMany({
        where: { battleId, userId: winnerId },
        data: { isWinner: true },
      });
      const playerAScore = winnerId === results[0].userId ? 1 : 0;
      await updateRatingAfterBattle(battleId, results[0].userId, results[1].userId, playerAScore, tx);
    }

    return battle;
  });
}

export async function listBattles(filter: {
  status?: BattleStatus;
  type?: BattleType;
  page?: number;
  limit?: number;
  userId?: string;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: Prisma.CodingBattleWhereInput = {};
  if (filter.status) where.status = filter.status;
  if (filter.type) where.type = filter.type;
  if (filter.userId) {
    where.OR = [{ creatorId: filter.userId }, { participants: { some: { userId: filter.userId } } }];
  }

  const [battles, total] = await Promise.all([
    prisma.codingBattle.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      include: {
        creator: { select: { id: true, fullName: true } },
        opponent: { select: { id: true, fullName: true } },
        winner: { select: { id: true, fullName: true } },
        participants: { include: { user: { select: { id: true, fullName: true, registrationNumber: true } } } },
        _count: { select: { participants: true } },
      },
    }),
    prisma.codingBattle.count({ where }),
  ]);

  const sanitized = battles.map((b) => {
    const isParticipant =
      Boolean(filter.userId) &&
      (b.creatorId === filter.userId || b.participants.some((p) => p.userId === filter.userId));
    return {
      ...b,
      invitationCode: b.isPrivate && !isParticipant ? null : b.invitationCode,
    };
  });

  return { battles: sanitized, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getBattle(battleId: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: {
      creator: { select: { id: true, fullName: true, registrationNumber: true } },
      opponent: { select: { id: true, fullName: true, registrationNumber: true } },
      winner: { select: { id: true, fullName: true, registrationNumber: true } },
      participants: {
        include: { user: { select: { id: true, fullName: true, registrationNumber: true, section: true } } },
        orderBy: { joinedAt: "asc" },
      },
      problem: { select: { id: true, title: true, slug: true, difficulty: true } },
    },
  });
  if (!battle) throw new ApiError("Battle not found", 404);
  const serverTime = new Date().toISOString();
  const battleEndsAt = battle.startedAt
    ? new Date(new Date(battle.startedAt).getTime() + (battle.timeLimitMinutes || 30) * 60_000).toISOString()
    : null;
  return { ...battle, serverTime, battleEndsAt };
}

export async function createMatchmakingQueue(data: {
  battleType: BattleType;
  minElo?: number;
  maxElo?: number;
}, userId: string) {
  await prisma.matchmakingQueue.updateMany({
    where: { userId, status: MatchmakingStatus.QUEUED },
    data: { status: MatchmakingStatus.CANCELLED },
  });

  const userRating = await getOrCreateUserRating(userId);
  const queue = await prisma.matchmakingQueue.create({
    data: {
      userId,
      battleType: data.battleType,
      status: MatchmakingStatus.QUEUED,
      minElo: data.minElo,
      maxElo: data.maxElo,
      currentElo: userRating.currentRating,
    },
  });

  await addBattleJob({ type: "matchmaking", userId, battleType: data.battleType, queueId: queue.id });
  return queue;
}

export async function cancelMatchmaking(userId: string) {
  await prisma.matchmakingQueue.updateMany({
    where: { userId, status: MatchmakingStatus.QUEUED },
    data: { status: MatchmakingStatus.CANCELLED },
  });
  return { message: "Matchmaking cancelled" };
}

export async function findMatch(userId: string, battleType: BattleType) {
  const userRating = await getOrCreateUserRating(userId);
  const now = Date.now();
  const queues = await prisma.matchmakingQueue.findMany({
    where: { battleType, status: MatchmakingStatus.QUEUED, userId: { not: userId } },
    include: { user: true },
  });
  if (queues.length === 0) return null;
  queues.sort((a, b) => {
    const aDiff = Math.abs(a.currentElo! - userRating.currentRating);
    const bDiff = Math.abs(b.currentElo! - userRating.currentRating);
    if (aDiff !== bDiff) return aDiff - bDiff;
    return a.joinedAt.getTime() - b.joinedAt.getTime();
  });
  const best = queues[0];
  const eloDiff = Math.abs(best.currentElo! - userRating.currentRating);
  const waitMinutes = (now - best.joinedAt.getTime()) / 60000;
  if (eloDiff > 300 + waitMinutes * 50) return null;
  return { opponent: best.user, queueId: best.id, eloDiff };
}

export async function getRatingHistoryApi(userId: string, filter: { page?: number; limit?: number }) {
  return getRatingHistory(userId, filter);
}

export async function getLeaderboardApi(filter: { page?: number; limit?: number; division?: RatingDivision }) {
  return getLeaderboard(filter);
}

export async function finalizeBattleIdempotent(battleId: string) {
  const now = new Date();
  const claimed = await prisma.codingBattle.updateMany({
    where: { id: battleId, status: BattleStatus.STARTED },
    data: { status: BattleStatus.COMPLETED, endedAt: now },
  });
  if (claimed.count === 0) {
    return null;
  }

  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: {
      participants: {
        include: { user: { select: { id: true, fullName: true } } },
        orderBy: [{ score: "desc" }, { totalPenalty: "asc" }, { joinedAt: "asc" }],
      },
    },
  });
  if (!battle) return null;

  const participants = battle.participants || [];
  let winnerId: string | null = null;
  let winningTeam: "A" | "B" | null = null;

  const teamA = participants.filter((p) => (p.team || "A") === "A");
  const teamB = participants.filter((p) => p.team === "B");

  if (teamA.length > 0 && teamB.length > 0) {
    const scoreA = teamA.reduce((s, p) => s + (p.score || 0), 0);
    const scoreB = teamB.reduce((s, p) => s + (p.score || 0), 0);
    const penA = teamA.reduce((s, p) => s + (p.totalPenalty || 0), 0);
    const penB = teamB.reduce((s, p) => s + (p.totalPenalty || 0), 0);

    if (scoreA > scoreB || (scoreA === scoreB && scoreA > 0 && penA < penB)) {
      winningTeam = "A";
      winnerId = teamA[0]?.userId ?? null;
    } else if (scoreB > scoreA || (scoreA === scoreB && scoreB > 0 && penB < penA)) {
      winningTeam = "B";
      winnerId = teamB[0]?.userId ?? null;
    }
  } else if (participants.length >= 2) {
    const [top, second] = participants;
    if ((top.score || 0) > (second.score || 0)) {
      winnerId = top.userId;
    }
  }

  await prisma.$transaction(async (tx) => {
    if (winningTeam) {
      await tx.battleParticipant.updateMany({
        where: { battleId, team: winningTeam },
        data: { isWinner: true },
      });
    } else if (winnerId) {
      await tx.battleParticipant.updateMany({
        where: { battleId, userId: winnerId },
        data: { isWinner: true },
      });
    }

    await tx.codingBattle.update({
      where: { id: battleId },
      data: { winnerId },
    });

    const existingResult = await tx.battleResult.findFirst({
      where: { battleId },
      select: { id: true },
    });
    if (!existingResult) {
      const scoreA = teamA.reduce((s, p) => s + (p.score || 0), 0);
      const scoreB = teamB.reduce((s, p) => s + (p.score || 0), 0);
      const solvedA = teamA.reduce((s, p) => s + (p.problemsSolved || 0), 0);
      const solvedB = teamB.reduce((s, p) => s + (p.problemsSolved || 0), 0);
      const durationMs = battle.startedAt ? Math.max(0, now.getTime() - new Date(battle.startedAt).getTime()) : null;
      await tx.battleResult.create({
        data: {
          battleId,
          winnerId,
          isDraw: !winnerId && !winningTeam,
          participantAScore: scoreA,
          participantBScore: scoreB,
          participantAProblemsSolved: solvedA,
          participantBProblemsSolved: solvedB,
          battleDurationMs: durationMs,
          completedAt: now,
        },
      });
    }

    if (battle.type === BattleType.DUEL_1V1 && participants.length === 2 && winnerId) {
      const playerAScore = winnerId === participants[0].userId ? 1 : 0;
      await updateRatingAfterBattle(battleId, participants[0].userId, participants[1].userId, playerAScore, tx);
    }

    if (participants.length > 0) {
      await tx.notification.createMany({
        data: participants.map((p) => ({
          userId: p.userId,
          type: "INFO" as any,
          title: `Battle Completed: ${battle.title}`,
          content: winnerId
            ? p.userId === winnerId || (winningTeam && p.team === winningTeam)
              ? `Victory! You finished with ${p.score} pts.`
              : `Battle finalized. Your final score: ${p.score} pts.`
            : `Battle ended in a draw (${p.score} pts).`,
          link: `/student/battles/${battleId}`,
        })),
        skipDuplicates: true,
      });
    }
  });

  await invalidateCachePrefix("leaderboard:").catch(() => {});
  emitBattleUpdate(battleId, "battle:completed", { winnerId, winningTeam });
  emitBattleUpdate(battleId, "battle:updated", { action: "completed", winnerId, winningTeam });
  return { battleId, winnerId, winningTeam };
}

export async function getBattleDetails(battleId: string, viewerUserId: string, viewerRole: string) {
  const battle = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    include: {
      creator: { select: { id: true, fullName: true, registrationNumber: true } },
      winner: { select: { id: true, fullName: true, registrationNumber: true } },
      participants: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              registrationNumber: true,
              department: true,
              year: true,
              section: true,
            },
          },
        },
        orderBy: [{ score: "desc" }, { totalPenalty: "asc" }, { joinedAt: "asc" }],
      },
      problem: { select: { id: true, title: true, difficulty: true } },
    },
  });
  if (!battle) throw new ApiError("Battle not found", 404);

  const isPrivileged = ["FACULTY", "ADMIN", "SUPER_ADMIN"].includes(String(viewerRole || "").toUpperCase());
  const isParticipant =
    battle.creatorId === viewerUserId ||
    battle.participants.some((p) => p.userId === viewerUserId);

  const rawBattleSubs = await prisma.battleSubmission.findMany({
    where: {
      battleId,
      ...(isPrivileged ? {} : { participant: { userId: viewerUserId } }),
    },
    orderBy: { submittedAt: "desc" },
    take: 50,
    include: {
      participant: { select: { userId: true, team: true } },
    },
  });
  const qIds = [...new Set(rawBattleSubs.map((s) => s.problemId))];
  const qRows = qIds.length
    ? await prisma.question.findMany({
        where: { id: { in: qIds } },
        select: { id: true, title: true, difficulty: true },
      })
    : [];
  const qMap = new Map(qRows.map((q) => [q.id, q]));
  const mySubmissions = rawBattleSubs.map((s) => ({
    id: s.id,
    userId: s.participant?.userId || viewerUserId,
    questionId: s.problemId,
    problemId: s.problemId,
    language: s.language,
    status: s.status,
    score: s.score,
    passedTestCases: s.passedTestCases,
    totalTestCases: s.totalTestCases,
    executionTime: s.executionTime,
    executionTimeMs: s.executionTime,
    submittedAt: s.submittedAt,
    createdAt: s.submittedAt,
    question: qMap.get(s.problemId) || null,
  }));

  const teamA = battle.participants.filter((p) => (p.team || "A") === "A");
  const teamB = battle.participants.filter((p) => p.team === "B");

  return {
    battle: {
      id: battle.id,
      title: battle.title,
      description: battle.description,
      type: battle.type,
      difficulty: battle.difficulty,
      status: battle.status,
      timeLimitMinutes: battle.timeLimitMinutes,
      maxParticipants: battle.maxParticipants,
      startedAt: battle.startedAt,
      endedAt: battle.endedAt,
      createdAt: battle.createdAt,
      creator: battle.creator,
      winner: battle.winner,
      invitationCode: battle.isPrivate && !isParticipant && !isPrivileged ? null : battle.invitationCode,
      expiryReason:
        battle.status === BattleStatus.EXPIRED
          ? "Joining deadline elapsed before the battle was started."
          : null,
    },
    teams: {
      A: {
        totalScore: teamA.reduce((s, p) => s + (p.score || 0), 0),
        totalSolved: teamA.reduce((s, p) => s + (p.problemsSolved || 0), 0),
        members: teamA,
      },
      B: {
        totalScore: teamB.reduce((s, p) => s + (p.score || 0), 0),
        totalSolved: teamB.reduce((s, p) => s + (p.problemsSolved || 0), 0),
        members: teamB,
      },
    },
    scoreboard: battle.participants.map((p, idx) => ({
      rank: idx + 1,
      userId: p.userId,
      fullName: p.user?.fullName || "Participant",
      registrationNumber: p.user?.registrationNumber || "-",
      team: p.team || "A",
      score: p.score ?? 0,
      problemsSolved: p.problemsSolved ?? 0,
      totalPenalty: p.totalPenalty ?? 0,
      isWinner: p.isWinner,
      violationCount: p.violationCount ?? 0,
      isSuspended: p.isSuspended ?? false,
    })),
    submissions: mySubmissions,
  };
}

export async function requestRematch(battleId: string, actorUserId: string) {
  const prev = await prisma.codingBattle.findUnique({
    where: { id: battleId },
    select: {
      id: true,
      title: true,
      type: true,
      difficulty: true,
      timeLimitMinutes: true,
      maxParticipants: true,
      isPrivate: true,
    },
  });
  if (!prev) throw new ApiError("Original battle not found", 404);

  const cleanTitle = prev.title.startsWith("Rematch:") ? prev.title : `Rematch: ${prev.title}`;
  return createBattle(
    {
      title: cleanTitle.slice(0, 120),
      type: prev.type,
      difficulty: prev.difficulty || "MEDIUM",
      timeLimitMinutes: prev.timeLimitMinutes || 30,
      maxPlayers: prev.maxParticipants || 2,
      isPrivate: prev.isPrivate,
    },
    actorUserId
  );
}

export async function getMyBattleHistorySummary(userId: string) {
  const battles = await prisma.codingBattle.findMany({
    where: {
      OR: [{ creatorId: userId }, { participants: { some: { userId } } }],
    },
    include: {
      participants: {
        select: { userId: true, score: true, totalPenalty: true, isWinner: true, team: true },
      },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  let victories = 0;
  let defeats = 0;
  let draws = 0;
  let expired = 0;
  let cancelled = 0;
  let totalPointsEarned = 0;
  let penaltySum = 0;
  let completedCount = 0;

  for (const b of battles) {
    if (b.status === BattleStatus.EXPIRED) {
      expired += 1;
      continue;
    }
    if (b.status === BattleStatus.CANCELLED) {
      cancelled += 1;
      continue;
    }
    if (b.status === BattleStatus.COMPLETED) {
      completedCount += 1;
      const mine = b.participants.find((p) => p.userId === userId);
      totalPointsEarned += mine?.score ?? 0;
      penaltySum += mine?.totalPenalty ?? 0;
      if (!b.winnerId && !b.participants.some((p) => p.isWinner)) {
        draws += 1;
      } else if (b.winnerId === userId || mine?.isWinner) {
        victories += 1;
      } else {
        defeats += 1;
      }
    }
  }

  return {
    totalBattles: battles.length,
    completedBattles: completedCount,
    victories,
    defeats,
    draws,
    expired,
    cancelled,
    winPercentage: completedCount > 0 ? Math.round((victories / completedCount) * 100) : 0,
    totalPointsEarned,
    averagePenaltySec: completedCount > 0 ? Math.round(penaltySum / completedCount) : 0,
  };
}

export async function generateBattleResultPdf(
  battleId: string,
  viewerUserId: string,
  viewerRole: string
): Promise<Buffer> {
  const details = await getBattleDetails(battleId, viewerUserId, viewerRole);
  const { battle, teams, scoreboard } = details;

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: "A4", margin: 40 });
    const chunks: Buffer[] = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);

    const rgmLogo = path.resolve(process.cwd(), "assets/branding/rgmcet-logo.jpg");
    const cseLogo = path.resolve(process.cwd(), "assets/branding/cse-logo.png");
    if (fs.existsSync(rgmLogo)) {
      try { doc.image(rgmLogo, 40, 32, { width: 48, height: 48 }); } catch {}
    }
    if (fs.existsSync(cseLogo)) {
      try { doc.image(cseLogo, 507, 32, { width: 48, height: 48 }); } catch {}
    }

    doc
      .fontSize(12)
      .fillColor("#064E3B")
      .text("RAJEEV GANDHI MEMORIAL COLLEGE OF ENGINEERING & TECHNOLOGY", 95, 34, { width: 405, align: "center" });
    doc
      .fontSize(8.5)
      .fillColor("#4B5563")
      .text("(AUTONOMOUS) · NANDYAL – 518501, ANDHRA PRADESH, INDIA", 95, 50, { width: 405, align: "center" })
      .text("DEPARTMENT OF COMPUTER SCIENCE AND ENGINEERING · RGMCSE COMPILER", 95, 62, { width: 405, align: "center" });

    doc.moveTo(40, 90).lineTo(555, 90).strokeColor("#064E3B").lineWidth(1.2).stroke();

    doc.fontSize(15).fillColor("#111827").text("OFFICIAL CODING BATTLE RESULT REPORT", 40, 102, { align: "center" });
    doc.fontSize(10).fillColor("#374151").text(`${battle.title} (${battle.type} • ${battle.difficulty || "MEDIUM"})`, { align: "center" });
    doc.moveDown(0.8);

    doc
      .fontSize(9.5)
      .fillColor("#111827")
      .text(`Status: ${battle.status}   |   Duration: ${battle.timeLimitMinutes || 30} min   |   Winner: ${battle.winner?.fullName || "Draw / N/A"}`);
    doc.text(`Team Alpha Total: ${teams.A.totalScore} pts (${teams.A.totalSolved} solved)   |   Team Bravo Total: ${teams.B.totalScore} pts (${teams.B.totalSolved} solved)`);
    doc.moveDown(0.8);

    doc.fontSize(11).fillColor("#064E3B").text("Final Scoreboard");
    doc.moveDown(0.3);

    scoreboard.forEach((row) => {
      doc
        .fontSize(9)
        .fillColor("#1F2937")
        .text(
          `#${row.rank}  ${row.fullName} (${row.registrationNumber}) — Team ${row.team} — Score: ${row.score} pts — Solved: ${row.problemsSolved} — Penalty: ${row.totalPenalty}s${row.isWinner ? " [WINNER]" : ""}`
        );
    });

    doc.moveDown(1.5);
    doc
      .fontSize(8)
      .fillColor("#6B7280")
      .text(`Generated by RGMCSE Compiler on ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST`, { align: "center" });

    doc.end();
  });
}
