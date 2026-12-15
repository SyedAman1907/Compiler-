/**
 * CYNEX CodeArena - Academic Records Import Service
 *
 * Handles CSV/PDF import of student and faculty academic records.
 * Uses Node.js built-in modules for CSV parsing (no external dependency).
 * PDF parsing requires pdf-parse package.
 */

import { prisma } from "@/lib/prisma";
import { ApiError } from "@/middleware/error";
import { ImportSource, ImportStatus, AllocationGroup } from "@prisma/client";
import * as fs from "fs";
import * as path from "path";
import * as readline from "readline";

// =============================================================================
// CSV PARSING (built-in, no external dependency)
// =============================================================================

interface ParsedCSVRow {
  [key: string]: string;
}

export async function parseCSV(filePath: string): Promise<{ headers: string[]; rows: ParsedCSVRow[] }> {
  const fileContent = fs.readFileSync(filePath, "utf-8");
  const lines = fileContent.split(/\r?\n/).filter((line) => line.trim().length > 0);

  if (lines.length === 0) {
    throw new ApiError("CSV file is empty", 400);
  }

  const headers = lines[0].split(",").map((h) => h.trim().replace(/"/g, ""));
  const rows: ParsedCSVRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const values = parseCSVLine(lines[i]);
    const row: ParsedCSVRow = {};
    headers.forEach((header, index) => {
      row[header] = values[index] || "";
    });
    rows.push(row);
  }

  return { headers, rows };
}

function parseCSVLine(line: string): string[] {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
        current += '"';
        i++; // skip escaped quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      values.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  values.push(current);
  return values.map((v) => v.trim().replace(/^"|"$/g, ""));
}

// =============================================================================
// PDF PARSING (requires pdf-parse package)
// =============================================================================

export async function parsePDF(filePath: string): Promise<{ text: string; pages: number }> {
  try {
    // Dynamic import - supports pdf-parse v2 (PDFParse class) and v1 (default fn)
    const pdfParseModule = (await import("pdf-parse")) as Record<string, any>;
    const dataBuffer = fs.readFileSync(filePath);
    if (typeof pdfParseModule.PDFParse === "function") {
      const parser = new pdfParseModule.PDFParse({ data: dataBuffer });
      const result = await parser.getText();
      return { text: result.text || "", pages: result.total || 0 };
    }
    const pdfParse = pdfParseModule.default || pdfParseModule;
    const data = await pdfParse(dataBuffer);
    return { text: data.text, pages: data.numpages };
  } catch (err) {
    throw new ApiError(
      "PDF parsing requires pdf-parse package. Please run: npm install pdf-parse",
      500
    );
  }
}

// =============================================================================
// STUDENT MASTER IMPORT
// =============================================================================

export interface ImportValidationResult {
  totalRows: number;
  uniqueStudents: number;
  duplicates: number;
  missingNames: number;
  missingSections: number;
  missingFacultyMappings: number;
  conflictingNames: number;
  conflictingFacultyAssignments: number;
  existingRecordsUpdated: number;
  errors: string[];
  validRows: any[];
  invalidRows: any[];
}

export function validateStudentRows(
  rows: any[],
  academicYear: string,
  batch: string,
  year: number,
  semester: number
): ImportValidationResult {
  const errors: string[] = [];
  const validRows: any[] = [];
  const invalidRows: any[] = [];
  const seenRegNumbers = new Set<string>();
  const nameMap = new Map<string, string[]>();

  let duplicates = 0;
  let missingNames = 0;
  let missingSections = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const regNumber = (row["Registration Number"] || row["RegNo"] || row["registration_number"] || "").trim().toUpperCase();
    const fullName = (row["Name"] || row["Full Name"] || row["full_name"] || "").trim();
    const section = (row["Section"] || row["section"] || "").trim();
    const group = (row["Group"] || row["group"] || "A").trim().toUpperCase();

    if (!regNumber) {
      errors.push(`Row ${i + 2}: Missing registration number`);
      invalidRows.push({ row, rowNumber: i + 2, error: "Missing registration number" });
      continue;
    }

    if (seenRegNumbers.has(regNumber)) {
      duplicates++;
      errors.push(`Row ${i + 2}: Duplicate registration number ${regNumber}`);
      invalidRows.push({ row, rowNumber: i + 2, error: "Duplicate registration number" });
      continue;
    }
    seenRegNumbers.add(regNumber);

    if (!fullName) {
      missingNames++;
      errors.push(`Row ${i + 2}: Missing name for ${regNumber}`);
    }

    if (!section) {
      missingSections++;
    }

    if (nameMap.has(regNumber)) {
      nameMap.get(regNumber)!.push(fullName);
    } else {
      nameMap.set(regNumber, [fullName]);
    }

    validRows.push({
      regNumber,
      fullName,
      section: section || null,
      group: group === "B" ? AllocationGroup.B : AllocationGroup.A,
      academicYear,
      batch,
      year,
      semester,
    });
  }

  let conflictingNames = 0;
  for (const [regNumber, names] of nameMap.entries()) {
    const uniqueNames = new Set(names);
    if (uniqueNames.size > 1) {
      conflictingNames++;
    }
  }

  return {
    totalRows: rows.length,
    uniqueStudents: validRows.length,
    duplicates,
    missingNames,
    missingSections,
    missingFacultyMappings: 0,
    conflictingNames,
    conflictingFacultyAssignments: 0,
    existingRecordsUpdated: 0,
    errors,
    validRows,
    invalidRows,
  };
}

// =============================================================================
// FACULTY MASTER IMPORT
// =============================================================================

export function validateFacultyRows(
  rows: any[],
  academicYear: string,
  batch: string,
  year: number,
  semester: number
): ImportValidationResult {
  const errors: string[] = [];
  const validRows: any[] = [];
  const invalidRows: any[] = [];
  const seenEmployeeIds = new Set<string>();
  const tahseenBanuRows: number[] = [];

  let duplicates = 0;
  let missingNames = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const employeeId = (row["Employee ID"] || row["EmpId"] || row["employee_id"] || "").trim();
    const fullName = (row["Name"] || row["Full Name"] || row["full_name"] || "").trim();
    const designation = (row["Designation"] || row["designation"] || "").trim();
    const department = (row["Department"] || row["department"] || "").trim();
    const title = (row["Title"] || row["title"] || "").trim();

    if (fullName.includes("Tahseen Banu")) {
      tahseenBanuRows.push(i + 2);
    }

    if (!employeeId) {
      errors.push(`Row ${i + 2}: Missing employee ID`);
      invalidRows.push({ row, rowNumber: i + 2, error: "Missing employee ID" });
      continue;
    }

    if (seenEmployeeIds.has(employeeId)) {
      duplicates++;
      errors.push(`Row ${i + 2}: Duplicate employee ID ${employeeId}`);
      invalidRows.push({ row, rowNumber: i + 2, error: "Duplicate employee ID" });
      continue;
    }
    seenEmployeeIds.add(employeeId);

    if (!fullName) {
      missingNames++;
      errors.push(`Row ${i + 2}: Missing name for ${employeeId}`);
    }

    validRows.push({
      employeeId,
      fullName,
      designation: designation || null,
      department: department || null,
      title: title || null,
      isVerified: false,
      academicYear,
      batch,
      year,
      semester,
    });
  }

  if (tahseenBanuRows.length > 0) {
    errors.push(`Verification required: Ms./Mrs. S. Tahseen Banu appears in rows ${tahseenBanuRows.join(", ")} - HOD must verify correct title`);
  }

  return {
    totalRows: rows.length,
    uniqueStudents: validRows.length,
    duplicates,
    missingNames,
    missingSections: 0,
    missingFacultyMappings: 0,
    conflictingNames: 0,
    conflictingFacultyAssignments: 0,
    existingRecordsUpdated: 0,
    errors,
    validRows,
    invalidRows,
  };
}

// =============================================================================
// IMPORT EXECUTION
// =============================================================================

export async function importStudentMaster(
  rows: any[],
  academicYear: string,
  batch: string,
  year: number,
  semester: number,
  importedBy?: string
) {
  const validation = validateStudentRows(rows, academicYear, batch, year, semester);

  const imported: any[] = [];
  const updated: any[] = [];

  for (const row of validation.validRows) {
    try {
      const existing = await prisma.studentMaster.findUnique({
        where: { registrationNumber: row.regNumber },
      });

      if (existing) {
        const updatedRecord = await prisma.studentMaster.update({
          where: { registrationNumber: row.regNumber },
          data: {
            fullName: row.fullName,
            section: row.section,
            group: row.group,
            academicYear: row.academicYear,
            batch: row.batch,
            year: row.year,
            semester: row.semester,
          },
        });
        updated.push(updatedRecord);
      } else {
        const created = await prisma.studentMaster.create({
          data: {
            registrationNumber: row.regNumber,
            fullName: row.fullName,
            section: row.section,
            group: row.group,
            academicYear: row.academicYear,
            batch: row.batch,
            year: row.year,
            semester: row.semester,
          },
        });
        imported.push(created);
      }
    } catch (err) {
      validation.errors.push(`Import error for ${row.regNumber}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    ...validation,
    importedCount: imported.length,
    updatedCount: updated.length,
    imported,
    updated,
  };
}

export async function importFacultyMaster(
  rows: any[],
  academicYear: string,
  batch: string,
  year: number,
  semester: number,
  importedBy?: string
) {
  const validation = validateFacultyRows(rows, academicYear, batch, year, semester);

  const imported: any[] = [];
  const updated: any[] = [];

  for (const row of validation.validRows) {
    try {
      const existing = await prisma.facultyMaster.findUnique({
        where: { employeeId: row.employeeId },
      });

      if (existing) {
        const updatedRecord = await prisma.facultyMaster.update({
          where: { employeeId: row.employeeId },
          data: {
            fullName: row.fullName,
            designation: row.designation,
            department: row.department,
            title: row.title,
            academicYear: row.academicYear,
            batch: row.batch,
            year: row.year,
            semester: row.semester,
          },
        });
        updated.push(updatedRecord);
      } else {
        const created = await prisma.facultyMaster.create({
          data: {
            employeeId: row.employeeId,
            fullName: row.fullName,
            designation: row.designation,
            department: row.department,
            title: row.title,
            isVerified: false,
            academicYear: row.academicYear,
            batch: row.batch,
            year: row.year,
            semester: row.semester,
          },
        });
        imported.push(created);
      }
    } catch (err) {
      validation.errors.push(`Import error for ${row.employeeId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return {
    ...validation,
    importedCount: imported.length,
    updatedCount: updated.length,
    imported,
    updated,
  };
}

// =============================================================================
// LAB ALLOCATION CREATION
// =============================================================================

interface LabAllocationConfig {
  subjectCode: string;
  subjectName: string;
  group: AllocationGroup;
  facultyMappings: Array<{
    facultyEmployeeId: string;
    studentCount: number;
  }>;
}

export async function createLabAllocations(
  config: LabAllocationConfig[],
  academicYear: string,
  batch: string,
  year: number,
  semester: number
) {
  const allocations: any[] = [];

  for (const subjectConfig of config) {
    const students = await prisma.studentMaster.findMany({
      where: {
        group: subjectConfig.group,
        academicYear,
        batch,
        year,
        semester,
        isActive: true,
      },
      orderBy: { registrationNumber: "asc" },
    });

    if (students.length === 0) {
      throw new ApiError(
        `No students found for group ${subjectConfig.group} ${academicYear} ${batch} Year ${year} Sem ${semester}`,
        400
      );
    }

    let studentIndex = 0;
    for (const mapping of subjectConfig.facultyMappings) {
      const faculty = await prisma.facultyMaster.findUnique({
        where: { employeeId: mapping.facultyEmployeeId },
      });

      if (!faculty) {
        throw new ApiError(
          `Faculty not found: ${mapping.facultyEmployeeId}`,
          404
        );
      }

      const assignedStudents = students.slice(studentIndex, studentIndex + mapping.studentCount);
      studentIndex += mapping.studentCount;

      for (const student of assignedStudents) {
        try {
          const allocation = await prisma.labAllocation.create({
            data: {
              studentId: student.id,
              facultyId: faculty.id,
              subjectCode: subjectConfig.subjectCode,
              subjectName: subjectConfig.subjectName,
              group: subjectConfig.group,
              section: student.section,
              academicYear,
              batch,
              year,
              semester,
            },
          });
          allocations.push(allocation);
        } catch (err) {
          // Skip duplicate allocations
        }
      }
    }

    if (studentIndex < students.length) {
      throw new ApiError(
        `Not all students allocated for ${subjectConfig.subjectName}. ${students.length - studentIndex} students unassigned.`,
        400
      );
    }
  }

  return allocations;
}

// =============================================================================
// SECTION MASTER IMPORT
// =============================================================================

export async function importSectionMaster(
  rows: any[],
  academicYear: string,
  batch: string,
  year: number,
  semester: number,
  importedBy?: string
) {
  const imported: any[] = [];
  const errors: string[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const regNumber = (row["Registration Number"] || row["RegNo"] || "").trim().toUpperCase();
    const section = (row["Section"] || row["section"] || "").trim();

    if (!regNumber || !section) {
      errors.push(`Row ${i + 2}: Missing registration number or section`);
      continue;
    }

    try {
      await prisma.sectionMaster.upsert({
        where: {
          registrationNumber_academicYear_batch: {
            registrationNumber: regNumber,
            academicYear,
            batch,
          },
        },
        update: { section },
        create: {
          registrationNumber: regNumber,
          section,
          academicYear,
          batch,
          year,
          semester,
          importedBy: importedBy || undefined,
        },
      });

      await prisma.studentMaster.update({
        where: { registrationNumber: regNumber },
        data: { section },
      });

      imported.push({ regNumber, section });
    } catch (err) {
      errors.push(`Import error for ${regNumber}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { imported, errors };
}
