import { prisma } from "./prisma";

export interface AuthoritativeStudentRecord {
  id: string;
  registrationNumber: string;
  fullName: string;
  department: string;
  academicYear: string;
  year: number;
  semester: number;
  section: string;
  group: string;
  institutionalEmail: string;
  isActive: boolean;
  source: "SEPARATE_MASTER_DB" | "PRIMARY_DB_FALLBACK";
}

let masterClient: any = null;
let masterInitAttempted = false;

function getMasterClient() {
  const url = process.env.STUDENT_MASTER_DATABASE_URL?.trim();
  if (!url) return null;
  if (masterClient) return masterClient;
  if (masterInitAttempted) return null;
  masterInitAttempted = true;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PrismaClient } = require("../generated/student-master-client");
    masterClient = new PrismaClient({
      datasources: { db: { url } },
    });
    return masterClient;
  } catch {
    return null;
  }
}

export function normalizeRegNo(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "");
}

export function normalizeFullName(raw: unknown): string {
  return String(raw ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export async function getStudentMasterHealth() {
  const configured = Boolean(process.env.STUDENT_MASTER_DATABASE_URL?.trim());
  const client = getMasterClient();

  if (configured && client) {
    try {
      const totalStudents = await client.studentMasterRecord.count({ where: { status: "ACTIVE" } });
      return {
        configured: true,
        connected: true,
        mode: "SEPARATE_MASTER_DB" as const,
        totalStudents,
        message: `Connected to separate Student Master PostgreSQL database (${totalStudents} active records).`,
      };
    } catch (err: any) {
      const fallbackCount = await prisma.studentMaster.count({ where: { isActive: true } }).catch(() => 0);
      return {
        configured: true,
        connected: false,
        mode: "PRIMARY_DB_FALLBACK" as const,
        totalStudents: fallbackCount,
        message: `Separate Master DB unreachable (${err?.code || "connection error"}); using primary StudentMaster fallback (${fallbackCount} active records).`,
      };
    }
  }

  const primaryCount = await prisma.studentMaster.count({ where: { isActive: true } }).catch(() => 0);
  return {
    configured: false,
    connected: true,
    mode: "PRIMARY_DB_FALLBACK" as const,
    totalStudents: primaryCount,
    message: `STUDENT_MASTER_DATABASE_URL not configured; using primary StudentMaster table (${primaryCount} active records).`,
  };
}

export async function lookupStudentsByRegNos(
  regNos: string[]
): Promise<Map<string, AuthoritativeStudentRecord>> {
  const unique = Array.from(new Set(regNos.map(normalizeRegNo).filter(Boolean)));
  const out = new Map<string, AuthoritativeStudentRecord>();
  if (unique.length === 0) return out;

  const client = getMasterClient();
  if (client) {
    try {
      const rows = await client.studentMasterRecord.findMany({
        where: { registrationNumber: { in: unique } },
      });
      for (const r of rows) {
        const reg = normalizeRegNo(r.registrationNumber);
        out.set(reg, {
          id: r.id,
          registrationNumber: reg,
          fullName: r.fullName,
          department: r.department || "CSE",
          academicYear: r.academicYear || "2025-26",
          year: r.year || 3,
          semester: r.semester || 2,
          section: r.section || "A",
          group: r.group || "A",
          institutionalEmail: r.institutionalEmail || `${reg.toLowerCase()}@rgmcet.edu.in`,
          isActive: r.status === "ACTIVE",
          source: "SEPARATE_MASTER_DB",
        });
      }
    } catch {
      // Fall through to primary DB lookup for unresolved records
    }
  }

  const missing = unique.filter((u) => !out.has(u));
  if (missing.length > 0) {
    const fallbackRows = await prisma.studentMaster.findMany({
      where: { registrationNumber: { in: missing } },
      select: {
        id: true,
        registrationNumber: true,
        fullName: true,
        department: true,
        academicYear: true,
        year: true,
        semester: true,
        section: true,
        group: true,
        isActive: true,
      },
    });
    for (const r of fallbackRows) {
      const reg = normalizeRegNo(r.registrationNumber);
      out.set(reg, {
        id: r.id,
        registrationNumber: reg,
        fullName: r.fullName,
        department: r.department || "CSE",
        academicYear: r.academicYear || "2025-26",
        year: r.year || 3,
        semester: r.semester || 2,
        section: r.section || "A",
        group: r.group || "A",
        institutionalEmail: `${reg.toLowerCase()}@rgmcet.edu.in`,
        isActive: r.isActive,
        source: "PRIMARY_DB_FALLBACK",
      });
    }
  }

  return out;
}
