"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Award, FileCode, Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function MyMarks() {
  const [loading, setLoading] = useState(true);
  const [marks, setMarks] = useState<any[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    api.get("/student/marks")
      .then((res) => {
        const data = res.data.data || {};
        setMarks(data.marks || []);
        setTotal(data.total || 0);
      })
      .catch(() => { setMarks([]); setTotal(0); })
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="My Marks" subtitle="Your academic marks across all laboratory programs">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Total Marks</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{total}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Programs Completed</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{marks.filter((m) => m.status === "ACCEPTED").length}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Average Score</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">
              {marks.length > 0 ? ((marks.reduce((sum, m) => sum + (m.score || 0), 0) / marks.length).toFixed(1)) : 0}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Program</TableHead>
              <TableHead>Subject</TableHead>
              <TableHead className="w-1/5">Score</TableHead>
              <TableHead className="w-1/5">Status</TableHead>
              <TableHead className="w-1/5">Date</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={5} className="h-20">
                  <div className="flex items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin" />
                  </div>
                </TableCell>
              </TableRow>
            ) : marks.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-20 text-center text-muted-foreground text-sm">
                  No marks recorded yet.
                </TableCell>
              </TableRow>
            ) : (
              marks.map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-medium">{m.problemTitle || m.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{m.subject || "General"}</TableCell>
                  <TableCell>
                    <div className="font-medium">{m.score || 0} / {m.maxMarks || 100}</div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={m.status === "ACCEPTED" ? "success" : "secondary"}>
                      {m.status || "Pending"}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{m.submittedAt || "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </PageShell>
  );
}
