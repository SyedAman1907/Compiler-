import { PrismaClient } from "@prisma/client";
import argon2 from "argon2";

const prisma = new PrismaClient();

const DOB_PEPPER = "cynex-dob-pepper-change-in-production-min-32-chars-long";
const DEFAULT_DOB = "01/01/2004"; // DD/MM/YYYY - placeholder; HOD imports real credentials via Excel

async function main() {
  console.log("[Seed DOB] Setting DOB credentials for all students...");

  const students = await prisma.studentMaster.findMany({
    select: { id: true, registrationNumber: true },
  });

  let updated = 0;
  for (const s of students) {
    const dobHash = await argon2.hash(DEFAULT_DOB + DOB_PEPPER);
    await prisma.studentMaster.update({
      where: { id: s.id },
      data: { dobHash, dobConfigured: true },
    });
    updated++;
  }

  console.log(`[Seed DOB] Updated ${updated} students with DOB credential (${DEFAULT_DOB})`);
  console.log("[Seed DOB] NOTE: HOD should import real credentials via Excel import.");
}

main()
  .catch((e) => {
    console.error("[Seed DOB] Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
