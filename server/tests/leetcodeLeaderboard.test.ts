import { describe, it, expect } from "vitest";
import {
  buildLeetCodeLeaderboard,
  compareLinkedEntries,
  isExcludedLeaderboardAccount,
  normalizeRegistrationNumber,
  type LeaderboardCodingProfileRow,
  type LeaderboardRosterStudent,
} from "../src/services/leetcodeSync.service";

const SCORING = { easy: 1, medium: 3, hard: 5 };

function roster(reg: string, fullName: string): LeaderboardRosterStudent {
  return {
    id: `master-${reg}`,
    registrationNumber: reg,
    fullName,
    section: "A",
    group: "A",
  };
}

interface CpOverrides {
  studentId: string;
  reg: string | null; // StudentProfile.registrationNumber (NULL in production)
  userReg: string | null; // User.registrationNumber (authoritative roster link)
  role?: string;
  email?: string;
  isSuspended?: boolean;
  deletedAt?: Date | null;
  username?: string | null;
  verified?: boolean;
  totalSolved?: number;
  easySolved?: number;
  mediumSolved?: number;
  hardSolved?: number;
  lastSyncStatus?: string;
  lastSyncError?: string | null;
  isStale?: boolean;
}

function codingProfile(o: CpOverrides): LeaderboardCodingProfileRow {
  const easy = o.easySolved ?? 0;
  const medium = o.mediumSolved ?? 0;
  const hard = o.hardSolved ?? 0;
  return {
    studentId: o.studentId,
    leetcodeUsername: o.username ?? null,
    leetcodeProfileUrl: o.username ? `https://leetcode.com/u/${o.username}/` : null,
    verified: o.verified ?? false,
    easySolved: easy,
    mediumSolved: medium,
    hardSolved: hard,
    totalSolved: o.totalSolved ?? easy + medium + hard,
    codingPoints: easy * 1 + medium * 3 + hard * 5,
    contestRating: null,
    lastSyncedAt: o.lastSyncStatus === "SUCCESS" ? new Date("2026-12-21T00:00:00Z") : null,
    lastSyncStatus: o.lastSyncStatus ?? "NEVER",
    lastSyncError: o.lastSyncError ?? null,
    isStale: o.isStale ?? false,
    verificationStatus: o.verified ? "VERIFIED" : "PENDING",
    student: {
      id: o.studentId,
      registrationNumber: o.reg,
      user: {
        registrationNumber: o.userReg,
        role: o.role ?? "STUDENT",
        email: o.email ?? "student@college.edu",
        isSuspended: o.isSuspended ?? false,
        deletedAt: o.deletedAt ?? null,
      },
    },
  };
}

/**
 * Production-shaped fixture: StudentProfile.registrationNumber is NULL for
 * every row (the real bug), User.registrationNumber carries the roster link.
 */
const ROSTER: LeaderboardRosterStudent[] = [
  roster("24091A0514", "SYED AMAN MIRZANULLAH"),
  roster("24091A05C6", "BUDATALA MAHAMMAD RAFI"),
  roster("24091A0501", "SHAIK ABDUL MOEES"),
  roster("24091A0502", "MOPURI ABHINAY"),
  roster("24091A05J4", "EEDIGA URMILA"),
  roster("E2E1797264489385", "E2E Roster Row"),
];

const CODING_PROFILES: LeaderboardCodingProfileRow[] = [
  codingProfile({
    studentId: "sp-syed",
    reg: null,
    userReg: "24091A0514",
    username: "syedaman1907gnayRy",
    verified: false,
    easySolved: 127,
    mediumSolved: 76,
    hardSolved: 11,
    lastSyncStatus: "SUCCESS",
  }),
  codingProfile({
    studentId: "sp-rafi",
    reg: null,
    userReg: "24091A05C6",
    username: "rafi_22",
    verified: false,
    easySolved: 139,
    mediumSolved: 37,
    hardSolved: 1,
    lastSyncStatus: "SUCCESS",
  }),
  codingProfile({
    studentId: "sp-shaik",
    reg: null,
    userReg: "24091A0501",
    username: "shaik_moees",
    verified: true,
    easySolved: 40,
    mediumSolved: 9,
    hardSolved: 1,
    lastSyncStatus: "SUCCESS",
  }),
  // Sync that is failing: numbers must still be shown, with the failure surfaced.
  codingProfile({
    studentId: "sp-sync-fail",
    reg: null,
    userReg: "24091A05J4",
    username: "urmila_codes",
    verified: false,
    easySolved: 5,
    mediumSolved: 2,
    hardSolved: 0,
    lastSyncStatus: "RATE_LIMITED",
    lastSyncError: "LeetCode public API rate limit reached (HTTP 429)",
    isStale: true,
  }),
  // Confirmed test account whose registration number collides with the roster.
  codingProfile({
    studentId: "sp-e2e",
    reg: null,
    userReg: "E2E1797264489385",
    username: "e2e_cheater",
    email: "e2e-test-1797264489385@cynex.org",
    verified: true,
    easySolved: 999,
    mediumSolved: 999,
    hardSolved: 999,
    lastSyncStatus: "SUCCESS",
  }),
  // Non-student role with an official registration number.
  codingProfile({
    studentId: "sp-faculty",
    reg: null,
    userReg: "24091A0502",
    role: "FACULTY",
    username: "faculty_lc",
    easySolved: 500,
    lastSyncStatus: "SUCCESS",
  }),
  // Suspended student.
  codingProfile({
    studentId: "sp-suspended",
    reg: null,
    userReg: "24091A0502",
    username: "suspended_lc",
    isSuspended: true,
    easySolved: 700,
    lastSyncStatus: "SUCCESS",
  }),
];

function build(page = 1, limit = 25, viewer?: string) {
  return buildLeetCodeLeaderboard({
    studentMasters: ROSTER,
    codingProfiles: CODING_PROFILES,
    scoring: SCORING,
    page,
    limit,
    viewerRegistrationNumber: viewer,
  });
}

describe("LeetCode leaderboard — single source of truth", () => {
  it("links a coding profile through User.registrationNumber when StudentProfile.registrationNumber is NULL", () => {
    const { ranked } = build();
    const syed = ranked.find((e) => e.registrationNumber === "24091A0514");

    expect(syed, "student with a linked LeetCode account must appear as linked").toBeDefined();
    expect(syed!.linked).toBe(true);
    expect(syed!.leetcodeUsername).toBe("syedaman1907gnayRy");
    expect(syed!.totalSolved).toBe(214);
    expect(syed!.easySolved).toBe(127);
    expect(syed!.mediumSolved).toBe(76);
    expect(syed!.hardSolved).toBe(11);
    // Same numbers the profile page renders from GET /portal/student/coding-profile
    expect(syed!.codingPoints).toBe(127 * 1 + 76 * 3 + 11 * 5);
  });

  it("falls back to StudentProfile.registrationNumber when User.registrationNumber is absent", () => {
    const result = buildLeetCodeLeaderboard({
      studentMasters: [roster("24091A05ZZ", "FALLBACK STUDENT")],
      codingProfiles: [
        codingProfile({
          studentId: "sp-fallback",
          reg: "  24091a05zz ", // whitespace + lowercase must still match
          userReg: null,
          username: "fallback_user",
          easySolved: 3,
        }),
      ],
      scoring: SCORING,
    });

    expect(result.ranked).toHaveLength(1);
    expect(result.ranked[0].linked).toBe(true);
    expect(result.ranked[0].totalSolved).toBe(3);
  });

  it("shows unverified linked profiles and their numbers (verification is optional, never a gate)", () => {
    const { ranked } = build();
    const unverified = ranked.filter((e) => !e.verified);

    expect(unverified.length).toBeGreaterThan(0);
    for (const entry of unverified) {
      expect(entry.linked).toBe(true);
      expect(entry.leetcodeUsername).toBeTruthy();
      expect(entry.totalSolved).toBeGreaterThan(0);
    }
    // verified flag is exposed so the UI can badge it, not hide the row
    expect(ranked.find((e) => e.registrationNumber === "24091A0501")!.verified).toBe(true);
  });

  it("surfaces sync failures instead of silently showing zeros", () => {
    const { ranked, unranked } = build();
    const entry = [...ranked, ...unranked].find(
      (e) => e.registrationNumber === "24091A05J4"
    )!;

    expect(entry.leetcodeUsername).toBe("urmila_codes");
    expect(entry.totalSolved).toBe(7);
    expect(entry.lastSyncStatus).toBe("RATE_LIMITED");
    expect(entry.isStale).toBe(true);
    expect(entry.lastSyncError).toContain("429");
  });
});

describe("LeetCode leaderboard — ordering & pagination", () => {
  it("sorts globally by total solved desc BEFORE pagination", () => {
    const page1 = build(1, 2).ranked;
    const page2 = build(2, 2).ranked;
    const all = [...page1, ...page2];

    expect(all.map((e) => e.totalSolved)).toEqual([214, 177, 50, 7]);
    // ranks are global, not page-local
    expect(all.map((e) => e.rank)).toEqual([1, 2, 3, 4]);
    // sorted before slicing: the concatenated pages are globally non-increasing
    for (let i = 1; i < all.length; i++) {
      expect(all[i - 1].totalSolved).toBeGreaterThanOrEqual(all[i].totalSolved);
    }
    // comparator itself is a stable global ordering
    const sorted = [...all].sort(compareLinkedEntries);
    expect(sorted.map((e) => e.registrationNumber)).toEqual(
      all.map((e) => e.registrationNumber)
    );
  });

  it("reports pagination totals over linked accounts only", () => {
    const { pagination } = build(1, 2);
    expect(pagination.page).toBe(1);
    expect(pagination.limit).toBe(2);
    expect(pagination.total).toBe(4);
    expect(pagination.linkedCount).toBe(4);
    expect(pagination.totalPages).toBe(2);
    // every official roster student is still returned (unlinked list is complete)
    expect(pagination.unlinkedCount).toBe(ROSTER.length - 4);
  });

  it("displays linked accounts first and unlinked accounts last", () => {
    const { ranked, unranked } = build();

    expect(ranked.length).toBeGreaterThan(0);
    expect(unranked.length).toBeGreaterThan(0);
    expect(ranked.every((e) => e.linked)).toBe(true);
    expect(unranked.every((e) => !e.linked)).toBe(true);
    expect(unranked.map((e) => e.registrationNumber).sort()).toEqual([
      "24091A0502",
      "E2E1797264489385",
    ]);
  });

  it("resolves the viewer position for linked and unlinked students", () => {
    expect(build(1, 25, "24091A0514").viewerPosition).toEqual({
      rank: 1,
      section: "linked",
    });
    expect(build(1, 25, "24091A0502").viewerPosition).toEqual({
      rank: null,
      section: "unlinked",
    });
    expect(build(1, 25, "NOPE123").viewerPosition).toBeNull();
  });
});

describe("LeetCode leaderboard — roster integrity & exclusions", () => {
  it("keeps every official StudentMaster row exactly once", () => {
    const { ranked, unranked } = build();
    const seen = [...ranked, ...unranked].map((e) =>
      normalizeRegistrationNumber(e.registrationNumber)
    );

    expect(new Set(seen).size).toBe(seen.length);
    for (const sm of ROSTER) {
      expect(seen).toContain(normalizeRegistrationNumber(sm.registrationNumber));
    }
    expect(seen).toHaveLength(ROSTER.length);
  });

  it("excludes confirmed test/mock accounts, non-student roles and suspended users", () => {
    const { ranked, unranked } = build();
    const usernames = [...ranked, ...unranked]
      .map((e) => e.leetcodeUsername)
      .filter(Boolean);

    expect(usernames).not.toContain("e2e_cheater");
    expect(usernames).not.toContain("faculty_lc");
    expect(usernames).not.toContain("suspended_lc");
    // their inflated stats never leak into the ranking
    expect(ranked.every((e) => e.easySolved < 500)).toBe(true);
  });

  it("classifies excluded accounts explicitly", () => {
    expect(
      isExcludedLeaderboardAccount({
        role: "STUDENT",
        email: "someone@college.edu",
        isSuspended: false,
        deletedAt: null,
      })
    ).toBe(false);
    expect(
      isExcludedLeaderboardAccount({
        role: "FACULTY",
        email: "faculty@college.edu",
        isSuspended: false,
        deletedAt: null,
      })
    ).toBe(true);
    expect(
      isExcludedLeaderboardAccount({
        role: "STUDENT",
        email: "e2e-test-123@cynex.org",
        isSuspended: false,
        deletedAt: null,
      })
    ).toBe(true);
    expect(
      isExcludedLeaderboardAccount({
        role: "STUDENT",
        email: "someone@college.edu",
        isSuspended: true,
        deletedAt: null,
      })
    ).toBe(true);
    expect(
      isExcludedLeaderboardAccount({
        role: "STUDENT",
        email: "someone@college.edu",
        isSuspended: false,
        deletedAt: new Date(),
      })
    ).toBe(true);
  });
});
