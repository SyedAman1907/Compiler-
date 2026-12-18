import bcrypt from "bcryptjs";
import argon2 from "argon2";
import { prisma } from "../lib/prisma";
import { logger } from "../lib/logger";
import { invalidateCachePrefix } from "../lib/cache";

export type DemoCategory =
  | "testAccounts"
  | "placeholderFaculty"
  | "seededProblems"
  | "demoContests"
  | "demoForumTopics";

export interface DemoRecordItem {
  id: string;
  category: DemoCategory;
  label: string;
  identifier: string;
  classification: "VERIFIED_DEMO" | "REQUIRES_REVIEW" | "ARCHIVE_ONLY";
  dependenciesCount: number;
  requiresManualReview: boolean;
  protectedReason?: string;
  source: string;
}

const KNOWN_TEST_EMAILS = [
  "faculty.test@rgmcet.edu.in",
  "student.test@rgmcet.edu.in",
  "student@cynex.org",
  "demo@rgmcet.edu.in",
];

const KNOWN_SEED_SLUGS = [
  "two-sum",
  "reverse-string",
  "palindrome-number",
  "binary-search",
  "valid-parentheses",
  "maximum-subarray",
  "merge-two-sorted-lists",
  "climbing-stairs",
];

async function verifyAdminPassword(password: string, hash: string): Promise<boolean> {
  if (!password || !hash) return false;
  if (hash.startsWith("$argon2")) {
    return argon2.verify(hash, password);
  }
  return bcrypt.compare(password, hash);
}

export async function scanDemoData() {
  const [
    candidateUsers,
    candidateFaculty,
    candidateProblems,
    candidateContests,
    candidateTopics,
    protectedStudents,
    protectedAllocations,
    protectedLabPrograms,
    protectedSubmissions,
    protectedLabRecords,
  ] = await Promise.all([
    prisma.user.findMany({
      where: {
        deletedAt: null,
        OR: [
          { email: { in: KNOWN_TEST_EMAILS } },
          { email: { endsWith: "@cynex.org" } },
          { email: { contains: "demo." } },
          { email: { contains: ".test@" } },
        ],
      },
      select: { id: true, email: true, fullName: true, role: true, createdAt: true },
    }),
    prisma.facultyMaster.findMany({
      where: { isActive: true },
      include: { _count: { select: { allocations: true } } },
    }),
    prisma.problem.findMany({
      where: {
        deletedAt: null,
      },
      select: {
        id: true,
        slug: true,
        title: true,
        isPublished: true,
        createdBy: true,
        _count: { select: { submissions: true } },
      },
    }),
    prisma.contest.findMany({
      where: {
        deletedAt: null,
        OR: [
          { title: { contains: "Demo", mode: "insensitive" } },
          { title: { contains: "Sample", mode: "insensitive" } },
          { slug: { contains: "demo", mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        slug: true,
        title: true,
        status: true,
        _count: { select: { submissions: true, registrations: true } },
      },
    }),
    prisma.forumTopic.findMany({
      where: { status: { not: "ARCHIVED" } },
      select: {
        id: true,
        title: true,
        slug: true,
        authorId: true,
        authorName: true,
        _count: { select: { answers: true, comments: true } },
      },
    }),
    prisma.studentMaster.count(),
    prisma.labAllocation.count({ where: { isActive: true } }),
    prisma.problem.count({ where: { deletedAt: null, isPublished: true } }),
    prisma.submission.count(),
    prisma.laboratoryRecord.count(),
  ]);

  const items: DemoRecordItem[] = [];

  for (const u of candidateUsers) {
    if (u.email === "admin@rgmcet.edu.in") continue;
    items.push({
      id: u.id,
      category: "testAccounts",
      label: u.fullName || u.email,
      identifier: `${u.email} (${u.role})`,
      classification: "VERIFIED_DEMO",
      dependenciesCount: 0,
      requiresManualReview: false,
      source: "Known test/seed email pattern",
    });
  }

  for (const f of candidateFaculty) {
    const isPlaceholder =
      /^(placeholder|demo|test)/i.test(f.employeeId) ||
      /placeholder|test faculty|dr\.?\s*s\.?\s*rao|ms\.?\s*p\.?\s*nair/i.test(f.fullName);
    if (!isPlaceholder) continue;
    const hasAllocs = f._count.allocations > 0;
    items.push({
      id: f.id,
      category: "placeholderFaculty",
      label: f.fullName,
      identifier: f.employeeId,
      classification: hasAllocs ? "REQUIRES_REVIEW" : "VERIFIED_DEMO",
      dependenciesCount: f._count.allocations,
      requiresManualReview: hasAllocs,
      protectedReason: hasAllocs
        ? `Assigned to ${f._count.allocations} active student laboratory allocation(s). Reassign students before removal.`
        : undefined,
      source: "Placeholder/test faculty identifier check",
    });
  }

  const testUserIds = new Set(items.filter((i) => i.category === "testAccounts").map((i) => i.id));

  for (const p of candidateProblems) {
    const isSeeded =
      KNOWN_SEED_SLUGS.includes(p.slug) ||
      (p.createdBy ? testUserIds.has(p.createdBy) : false);
    if (!isSeeded) continue;
    const hasSubs = p._count.submissions > 0;
    items.push({
      id: p.id,
      category: "seededProblems",
      label: p.title,
      identifier: p.slug,
      classification: hasSubs ? "ARCHIVE_ONLY" : "VERIFIED_DEMO",
      dependenciesCount: p._count.submissions,
      requiresManualReview: false,
      protectedReason: hasSubs
        ? `Preserves ${p._count.submissions} historical submission(s); will unpublish/archive instead of deleting.`
        : undefined,
      source: KNOWN_SEED_SLUGS.includes(p.slug) ? "Default seeded practice problem" : "Created by test account",
    });
  }

  for (const c of candidateContests) {
    const deps = c._count.submissions + c._count.registrations;
    items.push({
      id: c.id,
      category: "demoContests",
      label: c.title,
      identifier: c.slug,
      classification: deps > 0 ? "REQUIRES_REVIEW" : "VERIFIED_DEMO",
      dependenciesCount: deps,
      requiresManualReview: deps > 0,
      protectedReason: deps > 0 ? `Has ${deps} registration/submission record(s)` : undefined,
      source: "Demo/sample contest title pattern",
    });
  }

  for (const t of candidateTopics) {
    const isDemoTopic =
      testUserIds.has(t.authorId) ||
      /welcome to cynex|sample discussion/i.test(t.title);
    if (!isDemoTopic) continue;
    items.push({
      id: t.id,
      category: "demoForumTopics",
      label: t.title,
      identifier: t.slug,
      classification: "VERIFIED_DEMO",
      dependenciesCount: t._count.answers + t._count.comments,
      requiresManualReview: false,
      source: testUserIds.has(t.authorId) ? "Authored by test account" : "Seeded discussion topic",
    });
  }

  const byCategory: Record<DemoCategory, number> = {
    testAccounts: items.filter((i) => i.category === "testAccounts").length,
    placeholderFaculty: items.filter((i) => i.category === "placeholderFaculty").length,
    seededProblems: items.filter((i) => i.category === "seededProblems").length,
    demoContests: items.filter((i) => i.category === "demoContests").length,
    demoForumTopics: items.filter((i) => i.category === "demoForumTopics").length,
  };

  return {
    scannedAt: new Date().toISOString(),
    environment: process.env.NODE_ENV || "development",
    totalIdentified: items.length,
    safeToCleanCount: items.filter((i) => !i.requiresManualReview).length,
    manualReviewCount: items.filter((i) => i.requiresManualReview).length,
    byCategory,
    protectedAcademicCounts: {
      officialStudents: protectedStudents,
      activeLabAllocations: protectedAllocations,
      officialLabPrograms: protectedLabPrograms,
      studentSubmissions: protectedSubmissions,
      laboratoryRecords: protectedLabRecords,
    },
    items,
  };
}

export async function previewDemoCleanup(categories?: DemoCategory[]) {
  const scan = await scanDemoData();
  const selectedSet = categories && categories.length > 0 ? new Set(categories) : null;
  const scoped = selectedSet ? scan.items.filter((i) => selectedSet.has(i.category)) : scan.items;

  return {
    dryRun: true,
    previewedAt: new Date().toISOString(),
    willClean: scoped.filter((i) => i.classification === "VERIFIED_DEMO"),
    willArchive: scoped.filter((i) => i.classification === "ARCHIVE_ONLY"),
    blockedForManualReview: scoped.filter((i) => i.requiresManualReview),
    protectedAcademicCounts: scan.protectedAcademicCounts,
  };
}

export async function clearDemoData(params: {
  actorId: string;
  password: string;
  confirmation: string;
  categories?: DemoCategory[];
  ipAddress?: string;
}) {
  if (params.confirmation !== "CLEAR VERIFIED DEMO DATA") {
    throw Object.assign(new Error('Typed confirmation must exactly match "CLEAR VERIFIED DEMO DATA"'), {
      statusCode: 400,
    });
  }

  const actor = await prisma.user.findUnique({
    where: { id: params.actorId },
    select: { id: true, email: true, role: true, passwordHash: true },
  });

  if (!actor || (actor.role !== "ADMIN" && actor.role !== "SUPER_ADMIN")) {
    throw Object.assign(new Error("Administrator authorization required"), { statusCode: 403 });
  }

  const validPwd = await verifyAdminPassword(params.password, actor.passwordHash);
  if (!validPwd) {
    throw Object.assign(new Error("Administrator password verification failed"), { statusCode: 401 });
  }

  const preview = await previewDemoCleanup(params.categories);
  const now = new Date();

  const summary = {
    cleanedTestAccounts: 0,
    cleanedPlaceholderFaculty: 0,
    cleanedProblems: 0,
    archivedProblems: 0,
    cleanedContests: 0,
    cleanedForumTopics: 0,
    skippedManualReview: preview.blockedForManualReview.length,
  };

  await prisma.$transaction(async (tx) => {
    const accountIds = preview.willClean.filter((i) => i.category === "testAccounts").map((i) => i.id);
    if (accountIds.length > 0) {
      const r = await tx.user.updateMany({
        where: { id: { in: accountIds }, deletedAt: null },
        data: { deletedAt: now, status: "INACTIVE" },
      });
      summary.cleanedTestAccounts = r.count;
    }

    const facultyIds = preview.willClean.filter((i) => i.category === "placeholderFaculty").map((i) => i.id);
    if (facultyIds.length > 0) {
      const r = await tx.facultyMaster.updateMany({
        where: { id: { in: facultyIds }, isActive: true },
        data: { isActive: false },
      });
      summary.cleanedPlaceholderFaculty = r.count;
    }

    const problemCleanIds = preview.willClean.filter((i) => i.category === "seededProblems").map((i) => i.id);
    if (problemCleanIds.length > 0) {
      const r = await tx.problem.updateMany({
        where: { id: { in: problemCleanIds }, deletedAt: null },
        data: { deletedAt: now, isPublished: false },
      });
      summary.cleanedProblems = r.count;
    }

    const problemArchiveIds = preview.willArchive.filter((i) => i.category === "seededProblems").map((i) => i.id);
    if (problemArchiveIds.length > 0) {
      const r = await tx.problem.updateMany({
        where: { id: { in: problemArchiveIds } },
        data: { isPublished: false },
      });
      summary.archivedProblems = r.count;
    }

    const contestIds = preview.willClean.filter((i) => i.category === "demoContests").map((i) => i.id);
    if (contestIds.length > 0) {
      const r = await tx.contest.updateMany({
        where: { id: { in: contestIds }, deletedAt: null },
        data: { deletedAt: now, status: "CANCELLED" },
      });
      summary.cleanedContests = r.count;
    }

    const topicIds = preview.willClean.filter((i) => i.category === "demoForumTopics").map((i) => i.id);
    if (topicIds.length > 0) {
      const r = await tx.forumTopic.updateMany({
        where: { id: { in: topicIds }, status: { not: "ARCHIVED" } },
        data: { status: "ARCHIVED" },
      });
      summary.cleanedForumTopics = r.count;
    }

    await tx.auditLog.create({
      data: {
        actorId: actor.id,
        action: "DEMO_DATA_CLEANUP",
        resource: "SYSTEM_DEMO_DATA",
        details: {
          categories: params.categories || "ALL",
          summary,
          protectedAcademicCounts: preview.protectedAcademicCounts,
        },
        ipAddress: params.ipAddress,
      },
    });

    const existingHist = await tx.platformSettings.findUnique({ where: { key: "demo_cleanup_history" } });
    const prevList = Array.isArray(existingHist?.value) ? (existingHist!.value as any[]) : [];
    const nextList = [
      {
        executedAt: now.toISOString(),
        executedBy: actor.email,
        categories: params.categories || ["ALL"],
        summary,
      },
      ...prevList.slice(0, 19),
    ];

    await tx.platformSettings.upsert({
      where: { key: "demo_cleanup_history" },
      create: { key: "demo_cleanup_history", value: nextList as any, updatedBy: actor.id },
      update: { value: nextList as any, updatedBy: actor.id },
    });
  });

  await Promise.all([
    invalidateCachePrefix("hod:"),
    invalidateCachePrefix("faculty:"),
    invalidateCachePrefix("student:"),
  ]);

  logger.info("[DemoData] Safe transactional cleanup executed", { actor: actor.email, summary });

  return {
    executedAt: now.toISOString(),
    summary,
    protectedAcademicCounts: preview.protectedAcademicCounts,
  };
}

export async function getDemoCleanupHistory() {
  const [historySetting, auditLogs] = await Promise.all([
    prisma.platformSettings.findUnique({ where: { key: "demo_cleanup_history" } }),
    prisma.auditLog.findMany({
      where: { action: "DEMO_DATA_CLEANUP" },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: { actor: { select: { email: true, fullName: true } } },
    }),
  ]);

  return {
    history: Array.isArray(historySetting?.value) ? historySetting!.value : [],
    auditLogs,
    backupPolicy: {
      softDeleteEnabled: true,
      archivePreservesSubmissions: true,
      productionAutoSeedingDisabled: true,
      note: "All cleanups use transactional soft-delete/archiving; official academic records remain untouched.",
    },
  };
}
