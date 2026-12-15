"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Plus, Users, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminFacultyManagement() {
  const [loading, setLoading] = useState(true);
  const [faculty, setFaculty] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/faculty")
      .then((res) => setFaculty(res.data.data || []))
      .catch(() => setFaculty([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Faculty Management" subtitle="Manage faculty accounts and assignments">
      <div className="flex items-center justify-between mb-4">
        <Button asChild>
          <a href="/admin/faculty/create">
            <Plus className="mr-2 h-4 w-4" /> Add Faculty
          </a>
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : faculty.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No faculty members found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Employee ID</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Designation</TableHead>
                <TableHead className="w-1/5">Status</TableHead>
                <TableHead className="w-1/4">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {faculty.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="font-medium">{f.fullName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{f.employeeId}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{f.department}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{f.designation}</TableCell>
                  <TableCell>
                    <Badge variant="success">Active</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" asChild variant="outline">
                        <a href={`/admin/faculty/${f.id}`}>View</a>
                      </Button>
                      <Button size="sm" asChild variant="outline">
                        <a href={`/admin/faculty/${f.id}/edit`}>Edit</a>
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
