import { PrismaClient, AllocationGroup } from "@prisma/client";

const prisma = new PrismaClient();

const ACADEMIC_YEAR = "2026-2027";
const BATCH = "2024";

// All students are III Year II Semester (each gets ML Lab + CNS Lab)
const TARGET_STUDENTS = 431;
const GROUP_A = 216;
const GROUP_B = 215;

// Faculty records (subjectCode used only to pick ML vs CNS faculty at allocation time)
const FACULTY = [
  { employeeId: "EMP1001", fullName: "Dr. S. Rao", designation: "Professor", department: "CSE", title: "Dr.", email: "s.rao@college.edu", subjectCode: "ML" },
  { employeeId: "EMP1002", fullName: "Ms. P. Nair", designation: "Associate Professor", department: "CSE", title: "Ms.", email: "p.nair@college.edu", subjectCode: "CNS" },
  { employeeId: "EMP1003", fullName: "Mr. K. Verma", designation: "Assistant Professor", department: "CSE", title: "Mr.", email: "k.verma@college.edu", subjectCode: "ML" },
  { employeeId: "EMP1004", fullName: "Dr. L. Reddy", designation: "Professor", department: "CSE", title: "Dr.", email: "l.reddy@college.edu", subjectCode: "CNS" },
  { employeeId: "EMP1005", fullName: "Mrs. S. Iyer", designation: "Assistant Professor", department: "CSE", title: "Mrs.", email: "s.iyer@college.edu", subjectCode: "ML" },
];

// Generate globally unique reg number: batch + year digit + section + running roll (4 digits)
let globalRoll = 1;
function nextRegNo(section: string): string {
  const r = String(globalRoll++).padStart(4, "0");
  return `${BATCH}CS3${section}${r}`;
}

async function main() {
  console.log("[Seed Academic] Starting idempotent academic master seed...");

  // --- Faculty (idempotent by employeeId) ---
  for (const f of FACULTY) {
    await prisma.facultyMaster.upsert({
      where: { employeeId: f.employeeId },
      update: {},
      create: {
        employeeId: f.employeeId,
        fullName: f.fullName,
        designation: f.designation,
        department: f.department,
        title: f.title,
        email: f.email,
        isVerified: true,
        isActive: true,
        academicYear: ACADEMIC_YEAR,
        batch: BATCH,
        year: 3,
        semester: 2,
      },
    });
  }
  console.log("[Seed Academic] Faculty upserted:", FACULTY.length);

  // --- Students: 431 III Year II Semester (216 Group A, 215 Group B) ---
  const studentsPerGroup = { A: GROUP_A, B: GROUP_B };
  let createdStudents = 0;

  for (const [group, target] of Object.entries(studentsPerGroup) as [string, number][]) {
    let count = 0;
    const sections = ["A", "B", "C"];
    let sectionIdx = 0;

    while (count < target) {
      const section = sections[sectionIdx % sections.length];
      sectionIdx++;
      const regNo = nextRegNo(section);

      const existing = await prisma.studentMaster.findUnique({ where: { registrationNumber: regNo } });
      if (existing) {
        count++;
        continue;
      }

      await prisma.studentMaster.create({
        data: {
          registrationNumber: regNo,
          fullName: `Student ${regNo}`,
          email: `${regNo.toLowerCase()}@college.edu`,
          group: group as AllocationGroup,
          section,
          academicYear: ACADEMIC_YEAR,
          batch: BATCH,
          year: 3,
          semester: 2,
          department: "Computer Science & Engineering",
          isActive: true,
        },
      });
      createdStudents++;
      count++;
    }
  }

  console.log("[Seed Academic] Students created/verified:", createdStudents);

  const totalStudents = await prisma.studentMaster.count();
  const groupA = await prisma.studentMaster.count({ where: { group: AllocationGroup.A } });
  const groupB = await prisma.studentMaster.count({ where: { group: AllocationGroup.B } });
  const iii = await prisma.studentMaster.count({ where: { year: 3, semester: 2, isActive: true } });
  console.log("[Seed Academic] Student totals:", { totalStudents, groupA, groupB, iiiYearIISem: iii });

  // --- Lab Allocations: ML Lab + CNS Lab for every III-II student ---
  const iiiStudents = await prisma.studentMaster.findMany({
    where: { year: 3, semester: 2, isActive: true },
    orderBy: { registrationNumber: "asc" },
  });

  const allFaculty = await prisma.facultyMaster.findMany({ where: { isActive: true } });
  const mlFacultyList = allFaculty.filter((f) => f.employeeId === "EMP1001" || f.employeeId === "EMP1003" || f.employeeId === "EMP1005");
  const cnsFacultyList = allFaculty.filter((f) => f.employeeId === "EMP1002" || f.employeeId === "EMP1004");

  let mlCount = 0;
  let cnsCount = 0;

  for (let i = 0; i < iiiStudents.length; i++) {
    const s = iiiStudents[i];
    const mlFac = mlFacultyList[i % mlFacultyList.length];
    const cnsFac = cnsFacultyList[i % cnsFacultyList.length];

    try {
      await prisma.labAllocation.create({
        data: {
          studentId: s.id,
          facultyId: mlFac.id,
          subjectCode: "ML",
          subjectName: "Machine Learning Lab",
          group: s.group,
          section: s.section || null,
          academicYear: ACADEMIC_YEAR,
          batch: BATCH,
          year: s.year,
          semester: s.semester,
          isActive: true,
        },
      });
      mlCount++;
    } catch (e: any) {
      if (e.code !== "P2002") throw e;
    }

    try {
      await prisma.labAllocation.create({
        data: {
          studentId: s.id,
          facultyId: cnsFac.id,
          subjectCode: "CNS",
          subjectName: "Cryptography & Network Security Lab",
          group: s.group,
          section: s.section || null,
          academicYear: ACADEMIC_YEAR,
          batch: BATCH,
          year: s.year,
          semester: s.semester,
          isActive: true,
        },
      });
      cnsCount++;
    } catch (e: any) {
      if (e.code !== "P2002") throw e;
    }
  }

  const totalAllocs = await prisma.labAllocation.count();
  const mlAllocs = await prisma.labAllocation.count({ where: { subjectCode: "ML" } });
  const cnsAllocs = await prisma.labAllocation.count({ where: { subjectCode: "CNS" } });
  console.log("[Seed Academic] Allocation totals:", { totalAllocs, mlAllocs, cnsAllocs });

  console.log("[Seed Academic] Academic master seed complete.");
}

main()
  .catch((e) => {
    console.error("[Seed Academic] Error:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
