"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, CheckCircle2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminAttendance() {
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/attendance")
      .then((res) => setRecords(res.data.data || []))
      .catch(() => setRecords([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Institutional Attendance" subtitle="View attendance across all lab sessions">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : records.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No attendance records found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Session</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Section</TableHead>
                <TableHead className="w-1/5">Present</TableHead>
                <TableHead className="w-1/5">Absent</TableHead>
                <TableHead className="w-1/5">Attendance %</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {records.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.sessionTitle}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.subject}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.section}</TableCell>
                  <TableCell className="text-sm font-medium">{r.present}</TableCell>
                  <TableCell className="text-sm font-medium">{r.absent}</TableCell>
                  <TableCell className="text-sm font-medium">{r.percentage}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
