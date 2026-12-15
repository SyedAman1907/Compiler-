-- CreateEnum
CREATE TYPE "public"."AllocationGroup" AS ENUM ('A', 'B');

-- CreateTable
CREATE TABLE "public"."StudentMaster" (
    "id" TEXT NOT NULL,
    "registrationNumber" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT,
    "group" "AllocationGroup" NOT NULL DEFAULT 'A',
    "section" TEXT,
    "academicYear" TEXT NOT NULL,
    "batch" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "semester" INTEGER NOT NULL,
    "department" TEXT,
    "isLateralEntry" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudentMaster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."FacultyMaster" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT,
    "designation" TEXT,
    "department" TEXT,
    "title" TEXT,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "academicYear" TEXT,
    "batch" TEXT,
    "year" INTEGER,
    "semester" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FacultyMaster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."LabAllocation" (
    "id" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "facultyId" TEXT NOT NULL,
    "subjectCode" TEXT NOT NULL,
    "subjectName" TEXT NOT NULL,
    "group" "AllocationGroup" NOT NULL,
    "section" TEXT,
    "academicYear" TEXT NOT NULL,
    "batch" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "semester" INTEGER NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LabAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."SectionMaster" (
    "id" TEXT NOT NULL,
    "registrationNumber" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "academicYear" TEXT NOT NULL,
    "batch" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "semester" INTEGER NOT NULL,
    "sourceFile" TEXT,
    "importedBy" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SectionMaster_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StudentMaster_registrationNumber_key" ON "public"."StudentMaster"("registrationNumber");

-- CreateIndex
CREATE INDEX "StudentMaster_registrationNumber_idx" ON "public"."StudentMaster"("registrationNumber");

-- CreateIndex
CREATE INDEX "StudentMaster_group_idx" ON "public"."StudentMaster"("group");

-- CreateIndex
CREATE INDEX "StudentMaster_section_idx" ON "public"."StudentMaster"("section");

-- CreateIndex
CREATE INDEX "StudentMaster_academicYear_idx" ON "public"."StudentMaster"("academicYear");

-- CreateIndex
CREATE INDEX "StudentMaster_year_idx" ON "public"."StudentMaster"("year");

-- CreateIndex
CREATE INDEX "StudentMaster_semester_idx" ON "public"."StudentMaster"("semester");

-- CreateIndex
CREATE UNIQUE INDEX "FacultyMaster_employeeId_key" ON "public"."FacultyMaster"("employeeId");

-- CreateIndex
CREATE INDEX "FacultyMaster_employeeId_idx" ON "public"."FacultyMaster"("employeeId");

-- CreateIndex
CREATE INDEX "FacultyMaster_email_idx" ON "public"."FacultyMaster"("email");

-- CreateIndex
CREATE INDEX "FacultyMaster_title_idx" ON "public"."FacultyMaster"("title");

-- CreateIndex
CREATE UNIQUE INDEX "LabAllocation_studentId_subjectCode_key" ON "public"."LabAllocation"("studentId", "subjectCode");

-- CreateIndex
CREATE INDEX "LabAllocation_studentId_idx" ON "public"."LabAllocation"("studentId");

-- CreateIndex
CREATE INDEX "LabAllocation_facultyId_idx" ON "public"."LabAllocation"("facultyId");

-- CreateIndex
CREATE INDEX "LabAllocation_subjectCode_idx" ON "public"."LabAllocation"("subjectCode");

-- CreateIndex
CREATE INDEX "LabAllocation_group_idx" ON "public"."LabAllocation"("group");

-- CreateIndex
CREATE INDEX "LabAllocation_academicYear_idx" ON "public"."LabAllocation"("academicYear");

-- CreateIndex
CREATE INDEX "LabAllocation_year_idx" ON "public"."LabAllocation"("year");

-- CreateIndex
CREATE INDEX "LabAllocation_semester_idx" ON "public"."LabAllocation"("semester");

-- CreateIndex
CREATE UNIQUE INDEX "SectionMaster_registrationNumber_academicYear_batch_key" ON "public"."SectionMaster"("registrationNumber", "academicYear", "batch");

-- CreateIndex
CREATE INDEX "SectionMaster_registrationNumber_idx" ON "public"."SectionMaster"("registrationNumber");

-- CreateIndex
CREATE INDEX "SectionMaster_section_idx" ON "public"."SectionMaster"("section");

-- AddForeignKey
ALTER TABLE "public"."LabAllocation" ADD CONSTRAINT "LabAllocation_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "public"."StudentMaster"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."LabAllocation" ADD CONSTRAINT "LabAllocation_facultyId_fkey" FOREIGN KEY ("facultyId") REFERENCES "public"."FacultyMaster"("id") ON DELETE CASCADE ON UPDATE CASCADE;
