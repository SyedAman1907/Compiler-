import { PrismaClient, Difficulty, UserRole, ContestStatus, ProposalStatus, AchievementType, CertificateType } from "@prisma/client";
import argon2 from "argon2";

const prisma = new PrismaClient();

async function main() {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEMO_SEED !== "true") {
    throw new Error("[Seed] Refusing to run demo seed in production without ALLOW_DEMO_SEED=true");
  }
  console.log("[Seed] Starting development seed...");

  const adminEmail = process.env.ADMIN_EMAIL || "admin@cynex.org";
  const adminPassword = process.env.ADMIN_PASSWORD || "ChangeMeAdmin123!";

  // Create super admin
  const adminPasswordHash = await argon2.hash(adminPassword);
  let admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      passwordHash: adminPasswordHash,
      fullName: "CYNEX Super Admin",
      role: UserRole.SUPER_ADMIN,
      status: "ACTIVE",
      emailVerified: true,
    },
  });
  console.log("[Seed] Super admin created:", admin.email);

  // Create sample student
  const studentPasswordHash = await argon2.hash("Student123!");
  const student = await prisma.user.upsert({
    where: { email: "student@college.edu" },
    update: {},
    create: {
      email: "student@college.edu",
      passwordHash: studentPasswordHash,
      fullName: "Alex Johnson",
      registrationNumber: "CS2021001",
      department: "Computer Science",
      year: 3,
      semester: 6,
      section: "A",
      collegeName: "Example College",
      role: UserRole.STUDENT,
      status: "ACTIVE",
      emailVerified: true,
    },
  });
  await prisma.studentProfile.upsert({
    where: { userId: student.id },
    update: {},
    create: { userId: student.id, totalXp: 0, level: 1 },
  });
  console.log("[Seed] Sample student created:", student.email);

  // Create sample club
  const club = await prisma.club.upsert({
    where: { slug: "cynex-coding-club" },
    update: {},
    create: {
      name: "CYNEX Coding Club",
      slug: "cynex-coding-club",
      description: "Official coding club of CYNEX",
      collegeName: "Example College",
    },
  });
  console.log("[Seed] Club created:", club.name);

  // Create sample problem tags
  const tags = ["Arrays", "Strings", "Linked Lists", "Trees", "Graphs", "Dynamic Programming"];
  for (const t of tags) {
    await prisma.problemTag.upsert({
      where: { name: t },
      update: {},
      create: { name: t, slug: t.toLowerCase().replace(/\s+/g, "-") },
    });
  }
  console.log("[Seed] Tags created");

  // Create sample problem
  const problem = await prisma.problem.upsert({
    where: { slug: "two-sum" },
    update: {},
    create: {
      title: "Two Sum",
      slug: "two-sum",
      description: "Given an array of integers nums and an integer target, return indices of the two numbers such that they add up to target.",
      difficulty: Difficulty.EASY,
      inputFormat: "First line: integer n. Second line: n space-separated integers. Third line: integer target.",
      outputFormat: "Two space-separated integers representing indices.",
      constraints: "2 <= nums.length <= 10^4\n-10^9 <= nums[i] <= 10^9",
      maxTimeLimit: 1000,
      maxMemoryLimit: 256,
      marks: 100,
      isPublished: true,
      isApproved: true,
      createdBy: admin.id,
    },
  });
  console.log("[Seed] Problem created:", problem.title);

  // Create sample achievements
  const achievements = [
    { name: "First Accepted Solution", slug: "first-accepted", type: AchievementType.FIRST_ACCEPTED, xpReward: 50 },
    { name: "Seven-Day Coding Streak", slug: "seven-day-streak", type: AchievementType.SEVEN_DAY_STREAK, xpReward: 100 },
    { name: "Problem Solver", slug: "problem-solver", type: AchievementType.PROBLEM_SOLVER, xpReward: 200 },
    { name: "Algorithm Master", slug: "algorithm-master", type: AchievementType.ALGORITHM_MASTER, xpReward: 500 },
    { name: "Contest Champion", slug: "contest-champion", type: AchievementType.CONTEST_CHAMPION, xpReward: 300 },
    { name: "Contest Organizer", slug: "contest-organizer", type: AchievementType.CONTEST_ORGANIZER, xpReward: 400 },
    { name: "Technical Leader", slug: "technical-leader", type: AchievementType.TECHNICAL_LEADER, xpReward: 500 },
    { name: "CYNEX Elite Coder", slug: "cynex-elite-coder", type: AchievementType.CYNEX_ELITE_CODER, xpReward: 1000 },
  ];
  for (const a of achievements) {
    await prisma.achievement.upsert({
      where: { slug: a.slug },
      update: {},
      create: a,
    });
  }
  console.log("[Seed] Achievements created");

  // Create platform settings
  await prisma.platformSettings.upsert({
    where: { key: "contest_timer_enabled" },
    update: {},
    create: { key: "contest_timer_enabled", value: true },
  });
  await prisma.platformSettings.upsert({
    where: { key: "anti_cheating_enabled" },
    update: {},
    create: { key: "anti_cheating_enabled", value: true },
  });
  console.log("[Seed] Platform settings created");

  console.log("[Seed] Development seed completed successfully.");
}

main()
  .catch((e) => {
    console.error("[Seed] Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
