"use client";

import { PageShell } from "@/components/PageShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Eye, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/services/api";
import { StudentDetailsDrawer } from "@/components/StudentDetailsDrawer";

export function FacultyStudents() {
  const [loading, setLoading] = useState(true);
  const [students, setStudents] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [selectedReg, setSelectedReg] = useState<string | null>(null);

  useEffect(() => {
    api
      .get("/faculty/students")
      .then((res) => setStudents(res.data.data || []))
      .catch(() => setStudents([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        String(s.fullName || "").toLowerCase().includes(q) ||
        String(s.registrationNumber || "").toLowerCase().includes(q) ||
        String(s.section || "").toLowerCase().includes(q)
    );
  }, [students, search]);

  return (
    <PageShell title="Students" subtitle="View assigned students and open unified live profiles">
      <div className="flex items-center justify-between mb-4">
        <div className="relative w-72">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, reg no, or section..."
            className="w-full rounded border border-input bg-background px-3 py-2 pl-9 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No students found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Registration Number</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Year / Semester</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((s) => (
                <TableRow key={s.id || s.registrationNumber}>
                  <TableCell className="font-medium">
                    <button
                      type="button"
                      onClick={() => setSelectedReg(s.registrationNumber)}
                      className="text-left hover:text-[#C2410C] hover:underline"
                    >
                      {s.fullName}
                    </button>
                  </TableCell>
                  <TableCell className="text-xs font-mono text-muted-foreground">
                    {s.registrationNumber}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{s.section || "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {s.academicYear || "2026-2027"} / Sem {s.semester ?? 2}
                  </TableCell>
                  <TableCell>
                    <Badge variant="success">Active</Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setSelectedReg(s.registrationNumber)}
                    >
                      <Eye className="h-3.5 w-3.5 mr-1" /> Profile
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <StudentDetailsDrawer
        identifier={selectedReg}
        onClose={() => setSelectedReg(null)}
      />
    </PageShell>
  );
}
