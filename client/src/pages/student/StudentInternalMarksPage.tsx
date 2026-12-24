"use client";

import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ClipboardList, Loader2 } from "lucide-react";
import { api } from "@/services/api";

export function StudentInternalMarksPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["student-internal-marks"],
    queryFn: async () => {
      const res = await api.get("/portal/student/internal-marks");
      return res.data?.data || [];
    },
  });

  const rows = Array.isArray(data) ? data : [];

  return (
    <PageShell
      title="Internal Marks"
      subtitle="Published subject-wise internal assessment marks and criteria breakdown"
    >
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-[#FF7F50]" />
            Published Internal Assessments ({rows.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {isLoading ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="h-6 w-6 animate-spin" />
            </div>
          ) : rows.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              No internal marks have been published yet.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Subject</TableHead>
                  <TableHead>Assessment</TableHead>
                  <TableHead>Faculty</TableHead>
                  <TableHead>Criteria 1</TableHead>
                  <TableHead>Criteria 2</TableHead>
                  <TableHead>Criteria 3</TableHead>
                  <TableHead>Total</TableHead>
                  <TableHead>Percentage</TableHead>
                  <TableHead>Published</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((m: any) => (
                  <TableRow key={m.id}>
                    <TableCell className="text-xs font-semibold">
                      {m.subjectCode} — {m.subjectName}
                    </TableCell>
                    <TableCell className="text-xs">{m.assessmentTitle}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{m.facultyName}</TableCell>
                    <TableCell className="text-xs">
                      <div className="text-[10px] text-muted-foreground">{m.criteria1Name}</div>
                      <span className="font-mono font-semibold">{m.criteria1 ?? "—"} / {m.criteria1Max}</span>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="text-[10px] text-muted-foreground">{m.criteria2Name}</div>
                      <span className="font-mono font-semibold">{m.criteria2 ?? "—"} / {m.criteria2Max}</span>
                    </TableCell>
                    <TableCell className="text-xs">
                      <div className="text-[10px] text-muted-foreground">{m.criteria3Name}</div>
                      <span className="font-mono font-semibold">{m.criteria3 ?? "—"} / {m.criteria3Max}</span>
                    </TableCell>
                    <TableCell className="font-mono text-xs font-bold">
                      {m.totalMarks} / {m.maxTotal}
                    </TableCell>
                    <TableCell>
                      <Badge variant={m.percentage >= 60 ? "success" : "warning"}>{m.percentage}%</Badge>
                    </TableCell>
                    <TableCell className="text-[11px] text-muted-foreground">
                      {m.publishedAt
                        ? new Date(m.publishedAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })
                        : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </PageShell>
  );
}
