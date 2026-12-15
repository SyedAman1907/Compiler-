/**
 * CYNEX CodeArena - Academic Import Controller
 *
 * Handles CSV/PDF import of student and faculty records,
 * lab allocation configuration, and section master imports.
 */

import { Request, Response, NextFunction } from "express";
import { parseCSV, parsePDF, importStudentMaster, importFacultyMaster, createLabAllocations, importSectionMaster } from "@/services/academicImport.service";
import { ApiError } from "@/middleware/error";
import { ImportSource, ImportStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { AuthRequest } from "@/middleware/auth";
import * as fs from "fs";
import * as path from "path";

export interface MulterRequest extends Request {
  file?: Express.Multer.File;
}

export async function uploadAndParseFile(req: Request, res: Response, next: NextFunction) {
  try {
    const multerReq = req as MulterRequest;
    if (!multerReq.file) {
      throw new ApiError("No file uploaded", 400);
    }

    const { academicYear, batch, year, semester, source } = req.body;

    if (!academicYear || !batch || !year || !semester) {
      throw new ApiError("academicYear, batch, year, semester are required", 400);
    }

    const filePath = multerReq.file.path;
    const fileExt = path.extname(multerReq.file.originalname).toLowerCase();
    let parsed: any;

    if (fileExt === ".csv") {
      parsed = parseCSV(filePath);
    } else if (fileExt === ".pdf") {
      parsed = await parsePDF(filePath);
    } else {
      throw new ApiError("Only CSV and PDF files are supported", 400);
    }

    // Create import record
    const importRecord: any = await prisma.importRecord.create({
      data: {
        fileName: multerReq.file.originalname,
        source: fileExt === ".csv" ? ImportSource.CSV : ImportSource.PDF,
        status: ImportStatus.EXTRACTING,
        totalRows: parsed.rows ? parsed.rows.length : 0,
        sourceFilePath: filePath,
      } as any,
    });

    res.json({
      success: true,
      data: {
        importId: importRecord.id,
        fileName: multerReq.file.originalname,
        source: fileExt === ".csv" ? "CSV" : "PDF",
        parsed: parsed.rows
          ? { headers: parsed.headers, rows: parsed.rows, count: parsed.rows.length }
          : { text: parsed.text, pages: parsed.pages },
        academicYear,
        batch,
        year: parseInt(year as string),
        semester: parseInt(semester as string),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function previewStudentImport(req: Request, res: Response, next: NextFunction) {
  try {
    const { importId, academicYear, batch, year, semester } = req.body;

    const importRecord: any = await prisma.importRecord.findUnique({
      where: { id: importId },
    });

    if (!importRecord) {
      throw new ApiError("Import record not found", 404);
    }

    const fileExt = path.extname(importRecord.fileName).toLowerCase();
    if (fileExt !== ".csv") {
      throw new ApiError("Student import requires CSV file", 400);
    }

    const parsed = await parseCSV(importRecord.sourceFilePath);
    const validation = {
      totalRows: parsed.rows.length,
      headers: parsed.headers,
      sampleRows: parsed.rows.slice(0, 5),
    };

    res.json({
      success: true,
      data: validation,
    });
  } catch (err) {
    next(err);
  }
}

export async function confirmStudentImport(req: Request, res: Response, next: NextFunction) {
  try {
    const { importId, academicYear, batch, year, semester } = req.body;
    const authReq = req as AuthRequest;

    const importRecord: any = await prisma.importRecord.findUnique({
      where: { id: importId },
    });

    if (!importRecord) {
      throw new ApiError("Import record not found", 404);
    }

    const fileExt = path.extname(importRecord.fileName).toLowerCase();
    if (fileExt !== ".csv") {
      throw new ApiError("Student import requires CSV file", 400);
    }

    const parsed = await parseCSV(importRecord.sourceFilePath);
    const result = await importStudentMaster(
      parsed.rows,
      academicYear,
      batch,
      parseInt(year),
      parseInt(semester),
      authReq.user?.id
    );

    await prisma.importRecord.update({
      where: { id: importId },
      data: {
        status: ImportStatus.IMPORTED,
        totalRows: result.totalRows,
        uniqueStudents: result.uniqueStudents,
        duplicates: result.duplicates,
        missingNames: result.missingNames,
        missingSections: result.missingSections,
        existingRecordsUpdated: result.updatedCount,
        importLog: {
          errors: result.errors,
          importedCount: result.importedCount,
          updatedCount: result.updatedCount,
        } as any,
        importedAt: new Date(),
        importedBy: authReq.user?.id || undefined,
      } as any,
    });

    res.json({
      success: true,
      data: {
        importedCount: result.importedCount,
        updatedCount: result.updatedCount,
        errors: result.errors,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function confirmFacultyImport(req: Request, res: Response, next: NextFunction) {
  try {
    const { importId, academicYear, batch, year, semester } = req.body;
    const authReq = req as AuthRequest;

    const importRecord: any = await prisma.importRecord.findUnique({
      where: { id: importId },
    });

    if (!importRecord) {
      throw new ApiError("Import record not found", 404);
    }

    const fileExt = path.extname(importRecord.fileName).toLowerCase();
    if (fileExt !== ".csv") {
      throw new ApiError("Faculty import requires CSV file", 400);
    }

    const parsed = await parseCSV(importRecord.sourceFilePath);
    const result = await importFacultyMaster(
      parsed.rows,
      academicYear,
      batch,
      parseInt(year),
      parseInt(semester),
      authReq.user?.id
    );

    await prisma.importRecord.update({
      where: { id: importId },
      data: {
        status: ImportStatus.IMPORTED,
        totalRows: result.totalRows,
        uniqueStudents: result.uniqueStudents,
        duplicates: result.duplicates,
        missingNames: result.missingNames,
        existingRecordsUpdated: result.updatedCount,
        importLog: {
          errors: result.errors,
          importedCount: result.importedCount,
          updatedCount: result.updatedCount,
        } as any,
        importedAt: new Date(),
        importedBy: authReq.user?.id || undefined,
      } as any,
    });

    res.json({
      success: true,
      data: {
        importedCount: result.importedCount,
        updatedCount: result.updatedCount,
        errors: result.errors,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function configureLabAllocations(req: Request, res: Response, next: NextFunction) {
  try {
    const { allocations, academicYear, batch, year, semester } = req.body;

    if (!allocations || !Array.isArray(allocations)) {
      throw new ApiError("allocations array is required", 400);
    }

    const result = await createLabAllocations(
      allocations,
      academicYear,
      batch,
      parseInt(year),
      parseInt(semester)
    );

    res.json({
      success: true,
      data: {
        allocationsCreated: result.length,
        allocations: result,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function confirmSectionImport(req: Request, res: Response, next: NextFunction) {
  try {
    const { importId, academicYear, batch, year, semester } = req.body;
    const authReq = req as AuthRequest;

    const importRecord: any = await prisma.importRecord.findUnique({
      where: { id: importId },
    });

    if (!importRecord) {
      throw new ApiError("Import record not found", 404);
    }

    const fileExt = path.extname(importRecord.fileName).toLowerCase();
    if (fileExt !== ".csv") {
      throw new ApiError("Section import requires CSV file", 400);
    }

    const parsed = await parseCSV(importRecord.sourceFilePath);
    const result = await importSectionMaster(
      parsed.rows,
      academicYear,
      batch,
      parseInt(year),
      parseInt(semester),
      authReq.user?.id
    );

    await prisma.importRecord.update({
      where: { id: importId },
      data: {
        status: ImportStatus.IMPORTED,
        importLog: {
          imported: result.imported,
          errors: result.errors,
        } as any,
        importedAt: new Date(),
        importedBy: authReq.user?.id || undefined,
      } as any,
    });

    res.json({
      success: true,
      data: {
        imported: result.imported,
        errors: result.errors,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getImportHistory(req: Request, res: Response, next: NextFunction) {
  try {
    const { page = 1, limit = 20 } = req.query;
    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);

    const [imports, total] = await Promise.all([
      (prisma as any).importRecord.findMany({
        skip,
        take: parseInt(limit as string),
        orderBy: { createdAt: "desc" },
        include: {
          importedByUser: {
            select: { id: true, fullName: true, email: true },
          },
        },
      }),
      (prisma as any).importRecord.count(),
    ]);

    res.json({
      success: true,
      data: {
        imports,
        total,
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        totalPages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function getStudentAllocations(req: Request, res: Response, next: NextFunction) {
  try {
    const {
      page = 1,
      limit = 25,
      search,
      year,
      semester,
      group,
      section,
      subjectCode,
      facultyEmployeeId,
    } = req.query;

    const where: any = {};

    if (search) {
      where.OR = [
        { student: { registrationNumber: { contains: search as string, mode: "insensitive" } } },
        { student: { fullName: { contains: search as string, mode: "insensitive" } } },
      ];
    }
    if (year) where.year = parseInt(year as string);
    if (semester) where.semester = parseInt(semester as string);
    if (group) where.group = group as any;
    if (section) where.section = section as string;
    if (subjectCode) where.subjectCode = subjectCode as string;
    if (facultyEmployeeId) {
      where.faculty = { employeeId: facultyEmployeeId as string };
    }

    const [allocations, total] = await Promise.all([
      (prisma as any).labAllocation.findMany({
        where,
        skip: (parseInt(page as string) - 1) * parseInt(limit as string),
        take: parseInt(limit as string),
        orderBy: { student: { registrationNumber: "asc" } },
        include: {
          student: {
            select: {
              id: true,
              registrationNumber: true,
              fullName: true,
              group: true,
              section: true,
              year: true,
              semester: true,
              academicYear: true,
              batch: true,
            },
          },
          faculty: {
            select: {
              id: true,
              employeeId: true,
              fullName: true,
              title: true,
            },
          },
        },
      }),
      (prisma as any).labAllocation.count({ where }),
    ]);

    res.json({
      success: true,
      data: {
        allocations: allocations.map((a: any) => ({
          id: a.id,
          registrationNumber: a.student.registrationNumber,
          studentName: a.student.fullName,
          year: a.student.year,
          semester: a.student.semester,
          group: a.group,
          section: a.section || "Pending",
          subjectCode: a.subjectCode,
          subjectName: a.subjectName,
          facultyEmployeeId: a.faculty.employeeId,
          facultyName: a.faculty.fullName,
          facultyTitle: a.faculty.title,
          accountRegistered: false,
        })),
        total,
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        totalPages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  } catch (err) {
    next(err);
  }
}
