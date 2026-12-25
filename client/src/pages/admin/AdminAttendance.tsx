"use client";

import { PageShell } from "@/components/PageShell";
import { AttendanceTablePanel } from "@/components/AttendanceTablePanel";

export function AdminAttendance() {
  return (
    <PageShell
      title="Institutional Attendance Monitor"
      subtitle="Consolidated student-level attendance across ML and CNS subject-specific allocations"
    >
      <AttendanceTablePanel endpoint="/admin/attendance" canEdit={false} />
    </PageShell>
  );
}
