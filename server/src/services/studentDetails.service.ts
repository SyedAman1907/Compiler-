import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";
import { invalidateCachePrefix } from "@/lib/cache";
import { formatFacultyName } from "@/utils/formatters";
import { isLegitimateLabExperiment } from "@/services/labProgramLibrary.service";
import { evaluateLabRecordEligibility } from "@/services/labRecord.service";
import { syncSingleCodingProfile, getUnifiedLeaderboard } from "@/services/leetcodeSync.service";

export interface SubjectAllocationSummary {
  allocationId: string;
  subjectCode: string;
  subjectName: string;
  section: string;
  group: string;
  facultyId: string;
  facultyName: string;
  facultyEmail: string | null;
  assignedExperiments: number;
  attemptedExperiments: number;
  acceptedExperiments: number;
  approvedExperiments: number;
  pendingReviews: number;
  rejectedExperiments: number;
  obtainedMarks: number | null;
  facultyAwardedMarks: number | null;
  maxMarks: number;
  completionPct: number | null;
  attendancePct: number | null;
  scheduledSessions: number;
  recordedSessions: number;
  presentSessions: number;
  absentSessions: number;
  lateSessions: number;
  excusedSessions: number;
  notRecordedSessions: number;
  labRecordEligibility: "ELIGIBLE" | "NOT_ELIGIBLE" | "NO_EXPERIMENTS";
  pdfStatus: string | null;
  recordId: string | null;
}

export interface LanguageStat {
  language: string;
  submissions: number;
  acceptedSubmissions: number;
  uniqueSolved: number;
  acceptanceRate: number | null;
}

export interface InternalMarkSummary {
  assessmentId: string;
  title: string;
  subjectCode: string;
  subjectName: string | null;
  academicYear: string;
  criteria1Name: string;
  criteria1Max: number;
  criteria1: number | null;
  criteria2Name: string;
  criteria2Max: number;
  criteria2: number | null;
  criteria3Name: string;
  criteria3Max: number;
  criteria3: number | null;
  totalMarks: number | null;
  maxTotal: number;
  status: string;
  publishedAt: string | null;
  updatedAt: string | null;
}

export interface PublicStudentDetails {
  // Legacy flat fields preserved for existing consumers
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

  // Unified rich profile payload
  viewerScope: "STAFF" | "SELF" | "PUBLIC";
  personal: {
    registrationNumber: string;
    fullName: string;
    department: string;
    academicYear: string;
    year: number;
    semester: number;
    section: string;
    group: string;
    email: string | null;
    emailVerified: boolean;
    mobileNumber: string | null;
    profileCompleted: boolean;
    dobConfigured: boolean;
    accountStatus: string;
    isSuspended: boolean;
    suspensionReason: string | null;
    lastActiveAt: string | null;
    mlAllocation: {
      section: string;
      group: string;
      facultyName: string;
    } | null;
    cnsAllocation: {
      section: string;
      group: string;
      facultyName: string;
    } | null;
  };
  leetcode: {
    linked: boolean;
    username: string | null;
    profileUrl: string | null;
    totalSolved: number;
    easySolved: number;
    mediumSolved: number;
    hardSolved: number;
    globalRanking: number | null;
    contestRating: number | null;
    contestsAttended: number;
    codingPoints: number;
    verified: boolean;
    verificationStatus: string;
    lastSyncStatus: string;
    lastSyncedAt: string | null;
    lastSyncError: string | null;
    isStale: boolean;
  };
  coding: {
    uniqueProblemsSolved: number;
    totalSubmissions: number;
    acceptedSubmissions: number;
    failedSubmissions: number;
    acceptanceRate: number | null;
    academicRank: number | null;
    practiceRank: number | null;
    overallRank: number | null;
    currentStreak: number;
    longestStreak: number;
    activeCodingDays: number;
    mostUsedLanguage: string | null;
    languages: LanguageStat[];
  };
  laboratories: SubjectAllocationSummary[];
  internalMarks: InternalMarkSummary[] | null;
  competitions: {
    battlesPlayed: number;
    battlesWon: number;
    battlesLost: number;
    battlesDrawn: number;
    winRate: number;
    contestsParticipated: number;
    contestsCompleted: number;
    bestContestRank: number | null;
    contestPoints: number;
    communityPoints: number;
    forumTopics: number;
  };
  attendanceAndViolations: {
    totalViolations: number;
    pendingReviews: number;
    approvedViolations: number;
    deniedViolations: number;
    activeSuspensions: Array<{
      id: string;
      reason: string;
      suspendedAt: string;
      labTitle: string | null;
    }>;
    accountSuspended: boolean;
    accountSuspensionReason: string | null;
    accountSuspendedAt: string | null;
    recentViolations: Array<{
      id: string;
      type: string;
      severity: string;
      reviewStatus: string;
      description: string | null;
      timestamp: string;
      reviewNotes: string | null;
    }>;
    attendance: {
      scheduledSessions: number;
      recordedSessions: number;
      present: number;
      absent: number;
      late: number;
      excused: number;
      notRecorded: number;
      attendancePct: number | null;
    };
  } | null;
}

function isPlaceholderEmail(email: string | null | undefined, regNo: string): boolean {
  if (!email) return true;
  const lower = email.trim().toLowerCase();
  if (!lower) return true;
  if (lower.endsWith("@college.edu")) return true;
  if (lower.endsWith("@example.com")) return true;
  if (lower === `${regNo.toLowerCase()}@rgmcet.edu.in`) return true;
  return false;
}

async function resolveViewerFacultyIds(viewerUserId: string): Promise<string[]> {
  const actor = await prisma.user.findUnique({
    where: { id: viewerUserId },
    select: {
      email: true,
      registrationNumber: true,
      facultyProfile: { select: { employeeId: true } },
    },
  });
  if (!actor) return [];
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
  if (or.length === 0) return [];
  const fms = await prisma.facultyMaster.findMany({ where: { OR: or }, select: { id: true } });
  return fms.map((f) => f.id);
}

async function resolveStudentRecords(identifier: string) {
  const clean = decodeURIComponent(identifier || "").trim();
  if (!clean) throw new ApiError("Student identifier is required", 400);

  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(clean);

  let user = await prisma.user.findFirst({
    where: isUuid
      ? {
          deletedAt: null,
          OR: [
            { id: clean },
            { registrationNumber: { equals: clean, mode: "insensitive" } },
          ],
        }
      : { deletedAt: null, registrationNumber: { equals: clean, mode: "insensitive" } },
    select: {
      id: true,
      registrationNumber: true,
      fullName: true,
      email: true,
      emailVerified: true,
      department: true,
      year: true,
      semester: true,
      section: true,
      status: true,
      isSuspended: true,
      suspensionReason: true,
      suspendedAt: true,
      lastLoginAt: true,
      codingStreaks: {
        select: { currentStreak: true, longestStreak: true, lastSolvedDate: true },
        take: 1,
      },
      studentProfile: {
        select: {
          id: true,
          profileImageUrl: true,
          currentStreak: true,
          longestStreak: true,
          lastSolvedAt: true,
          codingProfile: {
            select: {
              id: true,
              leetcodeUsername: true,
              leetcodeProfileUrl: true,
              verified: true,
              verificationStatus: true,
              easySolved: true,
              mediumSolved: true,
              hardSolved: true,
              totalSolved: true,
              codingPoints: true,
              contestRating: true,
              contestsAttended: true,
              globalRanking: true,
              lastSyncedAt: true,
              lastSyncStatus: true,
              lastSyncError: true,
              isStale: true,
            },
          },
        },
      },
    },
  });

  const regNo = (user?.registrationNumber || clean).toUpperCase();
  const master = await prisma.studentMaster.findFirst({
    where: isUuid && !user
      ? { OR: [{ id: clean }, { registrationNumber: regNo }] }
      : { registrationNumber: regNo },
    select: {
      id: true,
      registrationNumber: true,
      fullName: true,
      email: true,
      mobileNumber: true,
      department: true,
      academicYear: true,
      year: true,
      semester: true,
      section: true,
      group: true,
      dobConfigured: true,
      profileCompleted: true,
      isActive: true,
    },
  });

  if (!user && !master) {
    throw new ApiError("Student record not found", 404);
  }

  // If caller passed a StudentMaster ID and we didn't find user on first lookup, resolve user by regNo
  if (!user && master) {
    user = await prisma.user.findFirst({
      where: { deletedAt: null, registrationNumber: { equals: master.registrationNumber, mode: "insensitive" } },
      select: {
        id: true,
        registrationNumber: true,
        fullName: true,
        email: true,
        emailVerified: true,
        department: true,
        year: true,
        semester: true,
        section: true,
        status: true,
        isSuspended: true,
        suspensionReason: true,
        suspendedAt: true,
        lastLoginAt: true,
        codingStreaks: {
          select: { currentStreak: true, longestStreak: true, lastSolvedDate: true },
          take: 1,
        },
        studentProfile: {
          select: {
            id: true,
            profileImageUrl: true,
            currentStreak: true,
            longestStreak: true,
            lastSolvedAt: true,
            codingProfile: {
              select: {
                id: true,
                leetcodeUsername: true,
                leetcodeProfileUrl: true,
                verified: true,
                verificationStatus: true,
                easySolved: true,
                mediumSolved: true,
                hardSolved: true,
                totalSolved: true,
                codingPoints: true,
                contestRating: true,
                contestsAttended: true,
                globalRanking: true,
                lastSyncedAt: true,
                lastSyncStatus: true,
                lastSyncError: true,
                isStale: true,
              },
            },
          },
        },
      },
    });
  }

  const canonicalReg = (master?.registrationNumber || user?.registrationNumber || regNo).toUpperCase();
  return { user, master, regNo: canonicalReg };
}

export async function getStudentPublicDetails(
  identifier: string,
  viewerRole: string,
  battleId?: string,
  viewerUserId?: string
): Promise<PublicStudentDetails> {
  const upperRole = String(viewerRole || "").toUpperCase();
  const isHod = upperRole === "ADMIN" || upperRole === "SUPER_ADMIN";
  const isFaculty = upperRole === "FACULTY";
  const isStaff = isHod || isFaculty;

  const { user, master, regNo } = await resolveStudentRecords(identifier);
  const isSelf = Boolean(viewerUserId && user?.id && viewerUserId === user.id);

  // Enforce strict faculty authorization: assigned students only (unless inspecting a battle participant)
  if (isFaculty && viewerUserId && !battleId) {
    const facultyIds = await resolveViewerFacultyIds(viewerUserId);
    if (!master?.id || facultyIds.length === 0) {
      throw new ApiError("Student is not assigned to your laboratory allocations", 403);
    }
    const owns = await prisma.labAllocation.findFirst({
      where: {
        isActive: true,
        studentId: master.id,
        facultyId: { in: facultyIds },
      },
      select: { id: true },
    });
    if (!owns) {
      throw new ApiError("Student is not assigned to your laboratory allocations", 403);
    }
  }

  const viewerScope: "STAFF" | "SELF" | "PUBLIC" = isStaff ? "STAFF" : isSelf ? "SELF" : "PUBLIC";
  const includePrivateAcademic = isStaff || isSelf;

  const userId = user?.id ?? null;
  const studentProfileId = user?.studentProfile?.id ?? null;
  const studentMasterId = master?.id ?? null;

  // Batch fetch all independent relations in parallel (zero N+1!)
  const [
    allocations,
    submissions,
    labRecords,
    internalEntries,
    battleParts,
    battleRow,
    contestRegCount,
    contestParts,
    forumTopics,
    violations,
    suspensions,
    attendanceRows,
    labSchedules,
    subjects,
  ] = await Promise.all([
    studentMasterId
      ? prisma.labAllocation.findMany({
          where: { studentId: studentMasterId, isActive: true },
          include: {
            faculty: { select: { id: true, title: true, fullName: true, email: true } },
          },
          orderBy: { subjectCode: "asc" },
        })
      : Promise.resolve([]),
    userId
      ? prisma.submission.findMany({
          where: { userId },
          select: {
            id: true,
            language: true,
            status: true,
            score: true,
            obtainedMarks: true,
            facultyReviewStatus: true,
            facultyAwardedMarks: true,
            questionId: true,
            problemId: true,
            submittedAt: true,
            question: { select: { id: true, subjectId: true, maxMarks: true, marks: true } },
          },
          orderBy: { submittedAt: "desc" },
        })
      : Promise.resolve([]),
    studentMasterId && includePrivateAcademic
      ? prisma.laboratoryRecord.findMany({
          where: { studentMasterId },
          select: {
            id: true,
            labAllocationId: true,
            subjectCode: true,
            completedPrograms: true,
            totalPrograms: true,
            completionPct: true,
            pdfStatus: true,
            approvalStatus: true,
          },
        })
      : Promise.resolve([]),
    includePrivateAcademic
      ? prisma.internalMarkEntry.findMany({
          where: { registrationNumber: regNo },
          include: {
            assessment: {
              select: {
                id: true,
                title: true,
                subjectCode: true,
                subjectName: true,
                academicYear: true,
                criteria1Name: true,
                criteria1Max: true,
                criteria2Name: true,
                criteria2Max: true,
                criteria3Name: true,
                criteria3Max: true,
                maxTotal: true,
              },
            },
          },
          orderBy: { updatedAt: "desc" },
        })
      : Promise.resolve([]),
    userId
      ? prisma.battleParticipant.findMany({
          where: { userId },
          include: { battle: { select: { status: true, winnerId: true } } },
        })
      : Promise.resolve([]),
    battleId && userId
      ? prisma.battleParticipant
          .findFirst({
            where: { battleId, userId },
            select: { team: true, isReady: true, score: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
    userId ? prisma.contestRegistration.count({ where: { userId } }).catch(() => 0) : Promise.resolve(0),
    studentProfileId
      ? prisma.contestParticipant
          .findMany({
            where: { studentId: studentProfileId },
            select: { score: true, rank: true },
          })
          .catch(() => [])
      : Promise.resolve([]),
    userId ? prisma.forumTopic.count({ where: { authorId: userId, isHidden: false } }).catch(() => 0) : Promise.resolve(0),
    studentProfileId && isStaff
      ? prisma.violation
          .findMany({
            where: { studentId: studentProfileId },
            orderBy: { timestamp: "desc" },
            take: 50,
            select: {
              id: true,
              type: true,
              severity: true,
              reviewStatus: true,
              description: true,
              timestamp: true,
              reviewNotes: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    studentProfileId && isStaff
      ? prisma.suspension
          .findMany({
            where: { studentId: studentProfileId, isActive: true },
            orderBy: { suspendedAt: "desc" },
            select: {
              id: true,
              reason: true,
              suspendedAt: true,
              labSchedule: { select: { title: true } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    studentProfileId && includePrivateAcademic
      ? prisma.attendance
          .findMany({
            where: { studentId: studentProfileId },
            select: {
              status: true,
              labScheduleId: true,
              labSchedule: { select: { subject: { select: { code: true } } } },
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    includePrivateAcademic
      ? prisma.labSchedule
          .findMany({
            select: { id: true, subject: { select: { code: true } } },
          })
          .catch(() => [])
      : Promise.resolve([]),
    prisma.subject.findMany({ select: { id: true, code: true } }).catch(() => []),
  ]);

  const subjectCodeById = new Map(subjects.map((s) => [s.id, s.code.toUpperCase()]));
  const allocSubjectCodes = Array.from(new Set(allocations.map((a) => a.subjectCode.toUpperCase())));
  const allocSubjectIds = subjects
    .filter((s) => allocSubjectCodes.includes(s.code.toUpperCase()))
    .map((s) => s.id);

  // Fetch legitimate published lab experiments for the student's assigned subjects
  const allSubjectQuestions =
    includePrivateAcademic && allocSubjectIds.length > 0
      ? await prisma.question
          .findMany({
            where: {
              subjectId: { in: allocSubjectIds },
              isPublished: true,
            },
            select: {
              id: true,
              title: true,
              slug: true,
              source: true,
              subjectId: true,
              maxMarks: true,
              marks: true,
              usageEligibility: true,
              workflowStatus: true,
            },
          })
          .catch(() => [])
      : [];

  const legitimateExperiments = allSubjectQuestions.filter((q) =>
    isLegitimateLabExperiment(q as any)
  );

  // Canonical coding metrics (single source of truth matching Academic Intelligence)
  const acceptedSubs = submissions.filter((s) => s.status === "ACCEPTED");
  const failedSubs = submissions.filter(
    (s) => s.status !== "ACCEPTED" && s.status !== "QUEUED" && s.status !== "PROCESSING"
  );
  const uniqueSolvedKeys = new Set<string>();
  const activeDaySet = new Set<string>();
  const langBuckets = new Map<
    string,
    { submissions: number; accepted: number; solvedKeys: Set<string> }
  >();

  for (const s of submissions) {
    const istDate = new Date(s.submittedAt).toLocaleDateString("en-CA", {
      timeZone: "Asia/Kolkata",
    });
    activeDaySet.add(istDate);

    const problemKey = s.questionId ? `Q:${s.questionId}` : s.problemId ? `P:${s.problemId}` : null;
    if (s.status === "ACCEPTED" && problemKey) {
      uniqueSolvedKeys.add(problemKey);
    }

    const subjCode = s.question?.subjectId ? subjectCodeById.get(s.question.subjectId) : undefined;
    const rawLang = String(s.language || "OTHER").toUpperCase();
    const displayLang = rawLang === "PYTHON" && subjCode === "ML" ? "PYTHON_ML" : rawLang;
    const bucket = langBuckets.get(displayLang) || {
      submissions: 0,
      accepted: 0,
      solvedKeys: new Set<string>(),
    };
    bucket.submissions += 1;
    if (s.status === "ACCEPTED") {
      bucket.accepted += 1;
      if (problemKey) bucket.solvedKeys.add(problemKey);
    }
    langBuckets.set(displayLang, bucket);
  }

  const orderedLanguages = ["C", "CPP", "JAVA", "PYTHON", "PYTHON_ML", "JAVASCRIPT", "SQL"];
  const languages: LanguageStat[] = orderedLanguages
    .filter((lang) => lang !== "PYTHON_ML" || langBuckets.has("PYTHON_ML"))
    .map((lang) => {
      const b = langBuckets.get(lang);
      const total = b?.submissions ?? 0;
      const accepted = b?.accepted ?? 0;
      return {
        language: lang,
        submissions: total,
        acceptedSubmissions: accepted,
        uniqueSolved: b?.solvedKeys.size ?? 0,
        acceptanceRate: total > 0 ? Math.round((accepted / total) * 100) : null,
      };
    });

  const mostUsedEntry = [...languages]
    .filter((l) => l.submissions > 0)
    .sort((a, b) => b.submissions - a.submissions || b.uniqueSolved - a.uniqueSolved)[0];

  const totalSubmissions = submissions.length;
  const acceptedSubmissions = acceptedSubs.length;
  const failedSubmissions = failedSubs.length;
  const acceptanceRate =
    totalSubmissions > 0 ? Math.round((acceptedSubmissions / totalSubmissions) * 100) : null;
  const uniqueProblemsSolved = uniqueSolvedKeys.size;

  // Separate ML and CNS lab breakdowns
  const recordByAlloc = new Map(labRecords.map((r) => [r.labAllocationId, r]));
  const scheduledBySubj = new Map<string, number>();
  for (const sc of labSchedules) {
    const code = (sc.subject?.code || "").toUpperCase();
    if (!code) continue;
    scheduledBySubj.set(code, (scheduledBySubj.get(code) || 0) + 1);
  }

  const laboratories: SubjectAllocationSummary[] = allocations.map((alloc) => {
    const code = alloc.subjectCode.toUpperCase();
    const subjExps = legitimateExperiments.filter(
      (q) => q.subjectId && subjectCodeById.get(q.subjectId) === code
    );
    const assignedExperiments = subjExps.length;
    let attemptedExperiments = 0;
    let acceptedExperiments = 0;
    let approvedExperiments = 0;
    let pendingReviews = 0;
    let rejectedExperiments = 0;
    let obtainedMarksSum = 0;
    let hasObtained = false;
    let awardedMarksSum = 0;
    let hasAwarded = false;
    let maxMarksSum = 0;

    for (const exp of subjExps) {
      const expMax = Number(exp.maxMarks || exp.marks || 10);
      maxMarksSum += expMax;
      const exSubs = submissions.filter((s) => s.questionId === exp.id);
      if (exSubs.length === 0) continue;
      attemptedExperiments += 1;

      const accepted = exSubs.filter((s) => s.status === "ACCEPTED");
      if (accepted.length > 0) {
        acceptedExperiments += 1;
        const bestObtained = Math.max(
          ...accepted.map((s) => Number(s.obtainedMarks ?? s.score ?? 0))
        );
        obtainedMarksSum += bestObtained;
        hasObtained = true;

        const approved = accepted.find((s) => s.facultyReviewStatus === "APPROVED");
        const rejected = accepted.find((s) => s.facultyReviewStatus === "REJECTED");
        if (approved) {
          approvedExperiments += 1;
          if (approved.facultyAwardedMarks !== null && approved.facultyAwardedMarks !== undefined) {
            awardedMarksSum += Number(approved.facultyAwardedMarks);
            hasAwarded = true;
          }
        } else if (rejected) {
          rejectedExperiments += 1;
        } else {
          pendingReviews += 1;
        }
      }
    }

    const subjAtt = attendanceRows.filter(
      (a) => (a.labSchedule?.subject?.code || "").toUpperCase() === code
    );
    const scheduledSessions = scheduledBySubj.get(code) || 0;
    const present = subjAtt.filter((a) => a.status === "PRESENT").length;
    const absent = subjAtt.filter((a) => a.status === "ABSENT").length;
    const late = subjAtt.filter((a) => a.status === "LATE").length;
    const excused = subjAtt.filter((a) => a.status === "EXCUSED").length;
    const recorded = subjAtt.length;
    const notRecorded = Math.max(0, scheduledSessions - recorded);
    const attendancePct =
      recorded > 0 ? Math.round(((present + late) / recorded) * 100) : null;

    const rec = recordByAlloc.get(alloc.id);
    const completionPct =
      assignedExperiments > 0
        ? Math.min(100, Math.round((acceptedExperiments / assignedExperiments) * 100))
        : null;
    const eligibility =
      assignedExperiments === 0
        ? "NO_EXPERIMENTS"
        : evaluateLabRecordEligibility(acceptedExperiments, assignedExperiments).eligible
        ? "ELIGIBLE"
        : "NOT_ELIGIBLE";

    return {
      allocationId: alloc.id,
      subjectCode: code,
      subjectName: alloc.subjectName || code,
      section: alloc.section || master?.section || "-",
      group: alloc.group || master?.group || "-",
      facultyId: alloc.facultyId,
      facultyName: alloc.faculty
        ? formatFacultyName(alloc.faculty.title, alloc.faculty.fullName)
        : "Not Assigned",
      facultyEmail: isStaff ? alloc.faculty?.email || null : null,
      assignedExperiments,
      attemptedExperiments,
      acceptedExperiments,
      approvedExperiments,
      pendingReviews,
      rejectedExperiments,
      obtainedMarks: hasObtained ? Number(obtainedMarksSum.toFixed(2)) : null,
      facultyAwardedMarks: hasAwarded ? Number(awardedMarksSum.toFixed(2)) : null,
      maxMarks: maxMarksSum,
      completionPct,
      attendancePct,
      scheduledSessions,
      recordedSessions: recorded,
      presentSessions: present,
      absentSessions: absent,
      lateSessions: late,
      excusedSessions: excused,
      notRecordedSessions: notRecorded,
      labRecordEligibility: eligibility,
      pdfStatus: rec?.pdfStatus || null,
      recordId: rec?.id || null,
    };
  });

  // LeetCode profile from StudentProfile.id (fixes broken user.id FK!)
  const cp = user?.studentProfile?.codingProfile ?? null;
  let leetcodeTotal = cp?.totalSolved ?? 0;
  let leetcodeEasy = cp?.easySolved ?? 0;
  let leetcodeMedium = cp?.mediumSolved ?? 0;
  let leetcodeHard = cp?.hardSolved ?? 0;
  let leetcodePoints = cp?.codingPoints ?? 0;
  let overallRank: number | null = null;
  let communityPoints = 0;
  let contestPoints = contestParts.reduce((acc, p) => acc + (p.score || 0), 0);
  let contestsParticipated = Math.max(contestRegCount, contestParts.length);

  // Unified Leaderboard cross-check (FIXED: reads lb.rows, NOT lb.entries!)
  try {
    const lb = await getUnifiedLeaderboard({
      page: 1,
      limit: 5,
      search: regNo,
      sortBy: "overall",
      viewerRole: isStaff ? upperRole : "STUDENT",
    });
    const row = Array.isArray(lb?.rows)
      ? lb.rows.find((e: any) => String(e.registrationNumber || "").toUpperCase() === regNo)
      : null;
    if (row) {
      if (typeof row.rank === "number") overallRank = row.rank;
      if (typeof row.communityPoints === "number") communityPoints = row.communityPoints;
      if (typeof row.contestPoints === "number" && contestPoints === 0) {
        contestPoints = row.contestPoints;
      }
      if (contestsParticipated === 0 && typeof row.contestsParticipated === "number") {
        contestsParticipated = row.contestsParticipated;
      }
      if (leetcodeTotal === 0 && typeof row.leetcodeTotal === "number") {
        leetcodeTotal = row.leetcodeTotal;
      }
      if (leetcodeEasy === 0 && typeof row.leetcodeEasy === "number") {
        leetcodeEasy = row.leetcodeEasy;
      }
      if (leetcodeMedium === 0 && typeof row.leetcodeMedium === "number") {
        leetcodeMedium = row.leetcodeMedium;
      }
      if (leetcodeHard === 0 && typeof row.leetcodeHard === "number") {
        leetcodeHard = row.leetcodeHard;
      }
    }
  } catch {
    overallRank = null;
  }

  // Competitive stats
  let battlesWon = 0;
  let battlesLost = 0;
  let battlesDrawn = 0;
  for (const bp of battleParts) {
    if (bp.battle.status === "COMPLETED") {
      if (!bp.battle.winnerId) battlesDrawn += 1;
      else if (bp.battle.winnerId === userId) battlesWon += 1;
      else battlesLost += 1;
    }
  }
  const battlesPlayed = battleParts.length;
  const winRate = battlesPlayed > 0 ? Math.round((battlesWon / battlesPlayed) * 100) : 0;

  const rankedContests = contestParts
    .map((p) => p.rank)
    .filter((r): r is number => typeof r === "number" && r > 0);
  const bestContestRank = rankedContests.length > 0 ? Math.min(...rankedContests) : null;

  // Real email hygiene: do not treat generated placeholders as verified student emails
  const candidateEmail = master?.email || user?.email || null;
  const hasRealEmail = !isPlaceholderEmail(candidateEmail, regNo);
  const visibleEmail = isStaff && hasRealEmail ? candidateEmail : isSelf && hasRealEmail ? candidateEmail : null;

  const mlAlloc = laboratories.find((l) => l.subjectCode === "ML");
  const cnsAlloc = laboratories.find((l) => l.subjectCode === "CNS");

  const lastSubDate = submissions[0]?.submittedAt ? new Date(submissions[0].submittedAt) : null;
  const lastLoginDate = user?.lastLoginAt ? new Date(user.lastLoginAt) : null;
  const lastActiveDate =
    lastSubDate && lastLoginDate
      ? lastSubDate > lastLoginDate
        ? lastSubDate
        : lastLoginDate
      : lastSubDate || lastLoginDate;

  const streakRow = user?.codingStreaks?.[0];
  const currentStreak = streakRow?.currentStreak ?? user?.studentProfile?.currentStreak ?? 0;
  const longestStreak = streakRow?.longestStreak ?? user?.studentProfile?.longestStreak ?? 0;

  const internalMarks: InternalMarkSummary[] | null = includePrivateAcademic
    ? internalEntries
        .filter((e) => isStaff || e.status === "PUBLISHED")
        .map((e) => ({
          assessmentId: e.assessmentId,
          title: e.assessment.title,
          subjectCode: e.subjectCode,
          subjectName: e.assessment.subjectName,
          academicYear: e.assessment.academicYear,
          criteria1Name: e.assessment.criteria1Name,
          criteria1Max: e.assessment.criteria1Max,
          criteria1: e.criteria1,
          criteria2Name: e.assessment.criteria2Name,
          criteria2Max: e.assessment.criteria2Max,
          criteria2: e.criteria2,
          criteria3Name: e.assessment.criteria3Name,
          criteria3Max: e.assessment.criteria3Max,
          criteria3: e.criteria3,
          totalMarks: e.totalMarks,
          maxTotal: e.maxTotal,
          status: e.status,
          publishedAt: e.publishedAt ? e.publishedAt.toISOString() : null,
          updatedAt: e.updatedAt ? e.updatedAt.toISOString() : null,
        }))
    : null;

  // Overall Attendance & Violations (staff-only)
  const totalScheduledSessions = laboratories.reduce((sum, l) => sum + l.scheduledSessions, 0);
  const attPresent = attendanceRows.filter((a) => a.status === "PRESENT").length;
  const attAbsent = attendanceRows.filter((a) => a.status === "ABSENT").length;
  const attLate = attendanceRows.filter((a) => a.status === "LATE").length;
  const attExcused = attendanceRows.filter((a) => a.status === "EXCUSED").length;
  const attRecorded = attendanceRows.length;
  const attNotRecorded = Math.max(0, totalScheduledSessions - attRecorded);
  const overallAttendancePct =
    attRecorded > 0 ? Math.round(((attPresent + attLate) / attRecorded) * 100) : null;

  const attendanceAndViolations = isStaff
    ? {
        totalViolations: violations.length,
        pendingReviews: violations.filter((v) => v.reviewStatus === "PENDING").length,
        approvedViolations: violations.filter((v) => v.reviewStatus === "CONFIRMED").length,
        deniedViolations: violations.filter(
          (v) => v.reviewStatus === "DISMISSED" || v.reviewStatus === "CLEARED"
        ).length,
        activeSuspensions: suspensions.map((s) => ({
          id: s.id,
          reason: s.reason,
          suspendedAt: s.suspendedAt.toISOString(),
          labTitle: s.labSchedule?.title || null,
        })),
        accountSuspended: Boolean(user?.isSuspended),
        accountSuspensionReason: user?.suspensionReason || null,
        accountSuspendedAt: user?.suspendedAt ? user.suspendedAt.toISOString() : null,
        recentViolations: violations.slice(0, 15).map((v) => ({
          id: v.id,
          type: v.type,
          severity: v.severity,
          reviewStatus: v.reviewStatus,
          description: v.description || null,
          timestamp: v.timestamp.toISOString(),
          reviewNotes: v.reviewNotes || null,
        })),
        attendance: {
          scheduledSessions: totalScheduledSessions,
          recordedSessions: attRecorded,
          present: attPresent,
          absent: attAbsent,
          late: attLate,
          excused: attExcused,
          notRecorded: attNotRecorded,
          attendancePct: overallAttendancePct,
        },
      }
    : null;

  return {
    userId,
    registrationNumber: regNo,
    fullName: master?.fullName || user?.fullName || "Student",
    profilePhotoUrl: user?.studentProfile?.profileImageUrl ?? null,
    department: master?.department || user?.department || "CSE",
    year: master?.year ?? user?.year ?? 3,
    semester: master?.semester ?? user?.semester ?? 2,
    section: master?.section || user?.section || "-",
    group: master?.group || "-",
    currentBattleTeam: battleRow?.team ?? null,
    readyStatus: battleRow?.isReady ?? null,
    currentBattleScore: battleRow?.score ?? null,
    problemsSolved: uniqueProblemsSolved,
    battlesParticipated: battlesPlayed,
    battlesWon,
    winPercentage: winRate,
    overallRank,
    leetcodeSolved: leetcodeTotal,
    contestParticipation: contestsParticipated,
    communityPoints,
    ...(isStaff ? { email: visibleEmail } : {}),

    viewerScope,
    personal: {
      registrationNumber: regNo,
      fullName: master?.fullName || user?.fullName || "Student",
      department: master?.department || user?.department || "CSE",
      academicYear: master?.academicYear || "2026-2027",
      year: master?.year ?? user?.year ?? 3,
      semester: master?.semester ?? user?.semester ?? 2,
      section: master?.section || user?.section || "-",
      group: master?.group || "-",
      email: visibleEmail,
      emailVerified: Boolean(hasRealEmail && user?.emailVerified),
      mobileNumber: isStaff ? master?.mobileNumber || null : null,
      profileCompleted: Boolean(master?.profileCompleted),
      dobConfigured: Boolean(master?.dobConfigured),
      accountStatus: master ? (master.isActive ? (user?.isSuspended ? "SUSPENDED" : "ACTIVE") : "INACTIVE") : user?.status || "ACTIVE",
      isSuspended: Boolean(user?.isSuspended),
      suspensionReason: isStaff ? user?.suspensionReason || null : null,
      lastActiveAt: lastActiveDate ? lastActiveDate.toISOString() : null,
      mlAllocation: mlAlloc
        ? { section: mlAlloc.section, group: mlAlloc.group, facultyName: mlAlloc.facultyName }
        : null,
      cnsAllocation: cnsAlloc
        ? { section: cnsAlloc.section, group: cnsAlloc.group, facultyName: cnsAlloc.facultyName }
        : null,
    },
    leetcode: {
      linked: Boolean(cp?.leetcodeUsername),
      username: cp?.leetcodeUsername || null,
      profileUrl: cp?.leetcodeProfileUrl || null,
      totalSolved: leetcodeTotal,
      easySolved: leetcodeEasy,
      mediumSolved: leetcodeMedium,
      hardSolved: leetcodeHard,
      globalRanking: cp?.globalRanking ?? null,
      contestRating: cp?.contestRating ?? null,
      contestsAttended: cp?.contestsAttended ?? 0,
      codingPoints: leetcodePoints,
      verified: Boolean(cp?.verified),
      verificationStatus: cp?.verificationStatus || "UNVERIFIED",
      lastSyncStatus: cp?.leetcodeUsername ? cp.lastSyncStatus || "NEVER" : "UNLINKED",
      lastSyncedAt: cp?.lastSyncedAt ? cp.lastSyncedAt.toISOString() : null,
      lastSyncError: cp?.lastSyncError || null,
      isStale: Boolean(cp?.isStale),
    },
    coding: {
      uniqueProblemsSolved,
      totalSubmissions,
      acceptedSubmissions,
      failedSubmissions,
      acceptanceRate,
      academicRank: null,
      practiceRank: null,
      overallRank,
      currentStreak,
      longestStreak,
      activeCodingDays: activeDaySet.size,
      mostUsedLanguage: mostUsedEntry?.language || null,
      languages,
    },
    laboratories,
    internalMarks,
    competitions: {
      battlesPlayed,
      battlesWon,
      battlesLost,
      battlesDrawn,
      winRate,
      contestsParticipated,
      contestsCompleted: contestParts.length,
      bestContestRank,
      contestPoints,
      communityPoints,
      forumTopics,
    },
    attendanceAndViolations,
  };
}

export async function refreshStudentLeetCodeDetails(
  identifier: string,
  viewerRole: string,
  viewerUserId: string
) {
  const upperRole = String(viewerRole || "").toUpperCase();
  const isHod = upperRole === "ADMIN" || upperRole === "SUPER_ADMIN";
  const isFaculty = upperRole === "FACULTY";
  const { user, master, regNo } = await resolveStudentRecords(identifier);

  const isSelf = Boolean(user?.id && user.id === viewerUserId);
  if (!isHod && !isSelf) {
    if (!isFaculty || !master?.id) {
      throw new ApiError("Unauthorized to refresh this student's LeetCode data", 403);
    }
    const facultyIds = await resolveViewerFacultyIds(viewerUserId);
    const owns = facultyIds.length
      ? await prisma.labAllocation.findFirst({
          where: { isActive: true, studentId: master.id, facultyId: { in: facultyIds } },
          select: { id: true },
        })
      : null;
    if (!owns) {
      throw new ApiError("Student is not assigned to your laboratory allocations", 403);
    }
  }

  const cpId = user?.studentProfile?.codingProfile?.id;
  if (!cpId || !user?.studentProfile?.codingProfile?.leetcodeUsername) {
    throw new ApiError(`Student ${regNo} has not linked a LeetCode profile yet`, 400);
  }

  const synced = await syncSingleCodingProfile(cpId);
  await Promise.all([
    invalidateCachePrefix("leaderboard:").catch(() => {}),
    invalidateCachePrefix("hod:").catch(() => {}),
    invalidateCachePrefix("faculty:").catch(() => {}),
    invalidateCachePrefix("student:").catch(() => {}),
  ]);

  const details = await getStudentPublicDetails(regNo, viewerRole, undefined, viewerUserId);
  return {
    syncStatus: synced.lastSyncStatus,
    syncError: synced.lastSyncError,
    lastSyncedAt: synced.lastSyncedAt,
    details,
  };
}
