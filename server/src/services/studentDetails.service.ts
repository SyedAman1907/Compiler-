import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";

export interface PublicStudentDetails {
  userId: string | null;
  registrationNumber: string;
  fullName: string;
  profilePhotoUrl: string | null;
  department: string;
  year: number;
  semester: number;
  section: string;
  group: string;
  currentBattleTeam: string | null;
  readyStatus: boolean | null;
  currentBattleScore: number | null;
  problemsSolved: number;
  battlesParticipated: number;
  battlesWon: number;
  winPercentage: number;
  overallRank: number | null;
  leetcodeSolved: number;
  contestParticipation: number;
  communityPoints: number;
  email?: string | null;
}

export async function getStudentPublicDetails(
  identifier: string,
  viewerRole: string,
  battleId?: string
): Promise<PublicStudentDetails> {
  const clean = decodeURIComponent(identifier || "").trim();
  if (!clean) throw new ApiError("Student identifier is required", 400);

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);

  const user = await prisma.user.findFirst({
    where: isUuid
      ? {
          OR: [
            { id: clean },
            { registrationNumber: { equals: clean, mode: "insensitive" } },
          ],
        }
      : { registrationNumber: { equals: clean, mode: "insensitive" } },
    select: {
      id: true,
      registrationNumber: true,
      fullName: true,
      email: true,
      department: true,
      year: true,
      semester: true,
      section: true,
      studentProfile: {
        select: {
          profileImageUrl: true,
        },
      },
    },
  });

  const regNo = (user?.registrationNumber || clean).toUpperCase();
  const master = await prisma.studentMaster.findUnique({
    where: { registrationNumber: regNo },
    select: {
      registrationNumber: true,
      fullName: true,
      department: true,
      year: true,
      semester: true,
      section: true,
      group: true,
    },
  });

  if (!user && !master) {
    throw new ApiError("Student record not found", 404);
  }

  let currentBattleTeam: string | null = null;
  let readyStatus: boolean | null = null;
  let currentBattleScore: number | null = null;
  let problemsSolved = 0;
  let battlesParticipated = 0;
  let battlesWon = 0;
  let leetcodeSolved = 0;
  let contestParticipation = 0;

  if (user?.id) {
    const [solvedCount, bpCount, wonCount, cp, contestCount, bp] = await Promise.all([
      prisma.solvedProblem.count({ where: { studentId: user.id } }).catch(() => 0),
      prisma.battleParticipant.count({ where: { userId: user.id } }).catch(() => 0),
      prisma.codingBattle.count({ where: { winnerId: user.id } }).catch(() => 0),
      prisma.codingProfile.findFirst({ where: { studentId: user.id }, select: { totalSolved: true } }).catch(() => null),
      prisma.contestRegistration.count({ where: { userId: user.id } }).catch(() => 0),
      battleId
        ? prisma.battleParticipant
            .findFirst({
              where: { battleId, userId: user.id },
              select: { team: true, isReady: true, score: true },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    problemsSolved = solvedCount;
    battlesParticipated = bpCount;
    battlesWon = wonCount;
    leetcodeSolved = cp?.totalSolved ?? 0;
    contestParticipation = contestCount;
    if (bp) {
      currentBattleTeam = bp.team || null;
      readyStatus = bp.isReady;
      currentBattleScore = bp.score ?? 0;
    }
  }

  const winPercentage =
    battlesParticipated > 0 ? Math.round((battlesWon / battlesParticipated) * 100) : 0;

  let overallRank: number | null = null;
  let communityPoints = 0;
  try {
    const { getUnifiedLeaderboard } = require("@/services/leetcodeSync.service");
    const lb = await getUnifiedLeaderboard({ page: 1, limit: 1, search: regNo, sortBy: "overall" });
    const row = Array.isArray(lb?.entries)
      ? lb.entries.find((e: any) => String(e.registrationNumber || "").toUpperCase() === regNo)
      : null;
    if (row) {
      if (typeof row.rank === "number") overallRank = row.rank;
      if (typeof row.communityPoints === "number") communityPoints = row.communityPoints;
      if (leetcodeSolved === 0 && typeof row.leetcodeTotal === "number") {
        leetcodeSolved = row.leetcodeTotal;
      }
      if (contestParticipation === 0 && typeof row.contestsParticipated === "number") {
        contestParticipation = row.contestsParticipated;
      }
    }
  } catch {
    overallRank = null;
  }

  const isPrivileged = ["FACULTY", "ADMIN", "SUPER_ADMIN"].includes(String(viewerRole || "").toUpperCase());

  return {
    userId: user?.id ?? null,
    registrationNumber: regNo,
    fullName: master?.fullName || user?.fullName || "Student",
    profilePhotoUrl: user?.studentProfile?.profileImageUrl ?? null,
    department: master?.department || user?.department || "CSE",
    year: master?.year ?? user?.year ?? 3,
    semester: master?.semester ?? user?.semester ?? 2,
    section: master?.section || user?.section || "-",
    group: master?.group || "A",
    currentBattleTeam,
    readyStatus,
    currentBattleScore,
    problemsSolved,
    battlesParticipated,
    battlesWon,
    winPercentage,
    overallRank,
    leetcodeSolved,
    contestParticipation,
    communityPoints,
    ...(isPrivileged ? { email: user?.email ?? null } : {}),
  };
}
