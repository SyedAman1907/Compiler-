import { prisma } from "../lib/prisma";

/**
 * Configurable year-wise & lateral-entry student registration classifier.
 * Never auto-creates student accounts — only classifies verified StudentMaster records
 * and flags mismatches for HOD review.
 */

export interface CohortRule {
  id: string;
  academicYear: string;
  year: number; // 1..4
  semester: number; // 1..2
  label: string;
  entryType: "REGULAR" | "LATERAL";
  pattern: string; // regex string, case-insensitive
  labSubjectCodes: string[];
}

export const DEFAULT_COHORT_RULES_2026_2027: CohortRule[] = [
  {
    id: "3-2-regular-2026",
    academicYear: "2026-2027",
    year: 3,
    semester: 2,
    label: "III B.Tech, II Semester (Regular)",
    entryType: "REGULAR",
    pattern: "^24091A05[0-9A-Z]{2}$",
    labSubjectCodes: ["ML", "CNS"],
  },
  {
    id: "3-2-lateral-2026",
    academicYear: "2026-2027",
    year: 3,
    semester: 2,
    label: "III B.Tech, II Semester (Lateral Entry)",
    entryType: "LATERAL",
    pattern: "^25095A05[0-9A-Z]{2}$",
    labSubjectCodes: ["ML", "CNS"],
  },
  {
    id: "2-2-regular-2026",
    academicYear: "2026-2027",
    year: 2,
    semester: 2,
    label: "II B.Tech, II Semester (Regular)",
    entryType: "REGULAR",
    pattern: "^25091A05[0-9A-Z]{2}$",
    labSubjectCodes: ["OS", "DBMS"],
  },
  {
    id: "2-2-lateral-2026",
    academicYear: "2026-2027",
    year: 2,
    semester: 2,
    label: "II B.Tech, II Semester (Lateral Entry)",
    entryType: "LATERAL",
    pattern: "^26095A05[0-9A-Z]{2}$",
    labSubjectCodes: ["OS", "DBMS"],
  },
];

export interface ClassificationResult {
  registrationNumber: string;
  matched: boolean;
  ruleId: string | null;
  academicYear: string | null;
  year: number | null;
  semester: number | null;
  entryType: "REGULAR" | "LATERAL" | null;
  labSubjectCodes: string[];
}

export function normalizeRegistrationNumber(regNo: string): string {
  return String(regNo || "").trim().toUpperCase();
}

export function classifyRegistrationNumber(
  regNo: string,
  rules: CohortRule[] = DEFAULT_COHORT_RULES_2026_2027
): ClassificationResult {
  const norm = normalizeRegistrationNumber(regNo);
  for (const rule of rules) {
    try {
      const re = new RegExp(rule.pattern, "i");
      if (re.test(norm)) {
        return {
          registrationNumber: norm,
          matched: true,
          ruleId: rule.id,
          academicYear: rule.academicYear,
          year: rule.year,
          semester: rule.semester,
          entryType: rule.entryType,
          labSubjectCodes: rule.labSubjectCodes,
        };
      }
    } catch {
      // ignore invalid custom regex pattern
    }
  }
  return {
    registrationNumber: norm,
    matched: false,
    ruleId: null,
    academicYear: null,
    year: null,
    semester: null,
    entryType: null,
    labSubjectCodes: [],
  };
}

export async function getConfiguredCohortRules(): Promise<CohortRule[]> {
  try {
    const row = await prisma.platformSettings.findUnique({ where: { key: "cohort_rules" } });
    const val = row?.value as any;
    if (Array.isArray(val?.rules) && val.rules.length > 0) {
      return val.rules as CohortRule[];
    }
  } catch {
    // fall through to defaults
  }
  return DEFAULT_COHORT_RULES_2026_2027;
}

export async function saveCohortRules(rules: CohortRule[], actorId: string) {
  return prisma.platformSettings.upsert({
    where: { key: "cohort_rules" },
    create: { key: "cohort_rules", value: { rules, updatedAt: new Date().toISOString(), updatedBy: actorId } as any },
    update: { value: { rules, updatedAt: new Date().toISOString(), updatedBy: actorId } as any },
  });
}

export async function getCohortClassificationConflicts() {
  const [rules, students] = await Promise.all([
    getConfiguredCohortRules(),
    prisma.studentMaster.findMany({
      where: { isActive: true },
      select: { id: true, registrationNumber: true, fullName: true, year: true, semester: true },
    }),
  ]);
  const conflicts: Array<{
    registrationNumber: string;
    fullName: string;
    storedYear: number;
    storedSemester: number;
    expectedYear: number | null;
    expectedSemester: number | null;
    reason: string;
  }> = [];

  for (const s of students) {
    const c = classifyRegistrationNumber(s.registrationNumber, rules);
    if (!c.matched) {
      conflicts.push({
        registrationNumber: s.registrationNumber,
        fullName: s.fullName,
        storedYear: s.year,
        storedSemester: s.semester,
        expectedYear: null,
        expectedSemester: null,
        reason: "Registration number does not match any active cohort pattern",
      });
    } else if (c.year !== s.year || c.semester !== s.semester) {
      conflicts.push({
        registrationNumber: s.registrationNumber,
        fullName: s.fullName,
        storedYear: s.year,
        storedSemester: s.semester,
        expectedYear: c.year,
        expectedSemester: c.semester,
        reason: `Stored ${s.year}-${s.semester} differs from cohort rule ${c.year}-${c.semester}`,
      });
    }
  }
  return { totalChecked: students.length, conflictCount: conflicts.length, conflicts };
}
