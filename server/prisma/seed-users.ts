import { PrismaClient, UserRole, UserStatus } from "@prisma/client";
import argon2 from "argon2";

const prisma = new PrismaClient();

const ADMIN_EMAIL = "admin@college.edu";
const ADMIN_PASSWORD = "Admin@123456";

const FACULTY = [
  { employeeId: "EMP1001", email: "s.rao@college.edu", password: "Faculty@123456" },
  { employeeId: "EMP1002", email: "p.nair@college.edu", password: "Faculty@123456" },
];

async function main() {
  console.log("[Seed Users] Creating admin and faculty users (idempotent)...");

  // Admin / HOD user
  const adminHash = await argon2.hash(ADMIN_PASSWORD);
  await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: {},
    create: {
      email: ADMIN_EMAIL,
      passwordHash: adminHash,
      fullName: "CYNEX Admin / HOD",
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
      emailVerified: true,
    },
  });
  console.log("[Seed Users] Admin:", ADMIN_EMAIL);

  // Faculty users (linked by email to FacultyMaster)
  for (const f of FACULTY) {
    const facultyMaster = await prisma.facultyMaster.findUnique({
      where: { employeeId: f.employeeId },
    });
    if (!facultyMaster || !facultyMaster.email) {
      console.log(`[Seed Users] Skipping faculty ${f.employeeId}: no FacultyMaster/email`);
      continue;
    }
    const hash = await argon2.hash(f.password);
    await prisma.user.upsert({
      where: { email: facultyMaster.email },
      update: {},
      create: {
        email: facultyMaster.email,
        passwordHash: hash,
        fullName: facultyMaster.fullName,
        role: UserRole.FACULTY,
        status: UserStatus.ACTIVE,
        emailVerified: true,
      },
    });
    console.log("[Seed Users] Faculty:", facultyMaster.email, "(", facultyMaster.fullName, ")");
  }

  console.log("[Seed Users] Done.");
}

main()
  .catch((e) => { console.error("[Seed Users] Error:", e); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
