"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Award, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function FacultyMarks() {
  const [loading, setLoading] = useState(true);
  const [marks, setMarks] = useState<any[]>([]);

  useEffect(() => {
    api.get("/faculty/marks")
      .then((res) => setMarks(res.data.data || []))
      .catch(() => setMarks([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Marks Calculation" subtitle="View and manage student marks">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : marks.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No marks recorded yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Program</TableHead>
                <TableHead className="w-1/5">Score</TableHead>
                <TableHead className="w-1/5">Max Marks</TableHead>
                <TableHead className="w-1/5">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {marks.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.studentName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{m.problemTitle}</TableCell>
                  <TableCell className="text-sm font-medium">{m.score || 0}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{m.maxMarks || 100}</TableCell>
                  <TableCell>
                    <Badge variant={m.status === "ACCEPTED" ? "success" : "secondary"}>
                      {m.status}
                    </Badge>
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
