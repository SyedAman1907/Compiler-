"use client";

import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Download, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function FacultyAttendance() {
  const [loading, setLoading] = useState(true);
  const [records, setRecords] = useState<any[]>([]);
  const [roster, setRoster] = useState<any[]>([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    Promise.all([
      api.get("/faculty/attendance").catch(() => ({ data: { data: [] } })),
      api.get("/portal/faculty/students?limit=100").catch(() => ({ data: { data: { students: [] } } })),
    ])
      .then(([attRes, rosRes]) => {
        setRecords(attRes.data?.data || []);
        setRoster(rosRes.data?.data?.students || []);
      })
      .finally(() => setLoading(false));
  }, []);

  const rows =
    records.length > 0
      ? records.map((r) => ({
          id: r.id,
          studentName: r.studentName,
          registrationNumber: r.registrationNumber,
          sessionTitle: r.sessionTitle,
          status: r.status,
          date: r.markedAt ? new Date(r.markedAt).toLocaleDateString() : r.date || "—",
        }))
      : roster.map((s) => ({
          id: s.id || s.registrationNumber,
          studentName: s.fullName,
          registrationNumber: s.registrationNumber,
          sessionTitle: `${s.subjectCode || "LAB"} (Group ${s.group || "-"})`,
          status: "NOT_RECORDED",
          date: "—",
        }));

  const filtered = rows.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      String(r.studentName || "").toLowerCase().includes(q) ||
      String(r.registrationNumber || "").toLowerCase().includes(q)
    );
  });

  function exportCsv() {
    const csv = [
      ["Registration No", "Student Name", "Session / Lab", "Status", "Date"].join(","),
      ...filtered.map((r) =>
        [r.registrationNumber, `"${r.studentName}"`, `"${r.sessionTitle}"`, r.status, r.date].join(",")
      ),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "faculty-attendance.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <PageShell title="Attendance" subtitle="Track student attendance across assigned laboratory sessions">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="relative w-64">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reg no or student..."
            className="w-full rounded border border-input bg-background px-3 py-2 pl-9 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <Button size="sm" variant="outline" onClick={exportCsv} disabled={filtered.length === 0}>
          <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No assigned students or attendance records found for this faculty account.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Registration Number</TableHead>
                <TableHead>Session / Lab</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.studentName}</TableCell>
                  <TableCell className="font-mono text-xs text-muted-foreground">{r.registrationNumber}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.sessionTitle}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        r.status === "PRESENT"
                          ? "success"
                          : r.status === "NOT_RECORDED"
                          ? "secondary"
                          : "destructive"
                      }
                    >
                      {r.status === "NOT_RECORDED" ? "Not recorded" : r.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{r.date}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
