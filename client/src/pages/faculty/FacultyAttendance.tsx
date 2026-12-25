"use client";

import { PageShell } from "@/components/PageShell";
import { AttendanceTablePanel } from "@/components/AttendanceTablePanel";

export function FacultyAttendance() {
  return (
    <PageShell
      title="Laboratory Attendance"
      subtitle="Mark and edit attendance for your assigned laboratory students"
    >
      <AttendanceTablePanel endpoint="/faculty/attendance" canEdit={true} />
    </PageShell>
  );
}
