"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Plus, Users, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminStudentManagement() {
  const [loading, setLoading] = useState(true);
  const [students, setStudents] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/students")
      .then((res) => setStudents(res.data.data || []))
      .catch(() => setStudents([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Student Management" subtitle="Manage student accounts and records">
      <div className="flex items-center justify-between mb-4">
        <Button asChild>
          <a href="/admin/students/create">
            <Plus className="mr-2 h-4 w-4" /> Add Student
          </a>
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : students.length === 0 ? (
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
                <TableHead className="w-1/5">Status</TableHead>
                <TableHead className="w-1/4">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.fullName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{s.registrationNumber}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{s.section}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{s.academicYear} / Sem {s.semester}</TableCell>
                  <TableCell>
                    <Badge variant="success">Active</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" asChild variant="outline">
                        <a href={`/admin/students/${s.id}`}>View</a>
                      </Button>
                      <Button size="sm" asChild variant="outline">
                        <a href={`/admin/students/${s.id}/edit`}>Edit</a>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
