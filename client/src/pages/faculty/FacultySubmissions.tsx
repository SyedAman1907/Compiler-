"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function FacultySubmissions() {
  const [loading, setLoading] = useState(true);
  const [submissions, setSubmissions] = useState<any[]>([]);

  useEffect(() => {
    api.get("/faculty/submissions")
      .then((res) => setSubmissions(res.data.data || []))
      .catch(() => setSubmissions([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Student Submissions" subtitle="Review and evaluate student code submissions">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : submissions.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No submissions found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Reg. Number</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead className="w-1/5">Status</TableHead>
                <TableHead className="w-1/5">Marks</TableHead>
                <TableHead className="w-1/4">Submitted</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {submissions.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium text-dark-espresso">{s.studentName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{s.registrationNumber}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{s.subjectName}</TableCell>
                  <TableCell>
                    <Badge variant={s.status === "ACCEPTED" ? "success" : s.status === "WRONG_ANSWER" ? "secondary" : "outline"}>
                      {s.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-sm font-medium text-dark-espresso">
                    {s.marksObtained || 0} / {s.maxMarks || 0}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{s.submittedAt || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
