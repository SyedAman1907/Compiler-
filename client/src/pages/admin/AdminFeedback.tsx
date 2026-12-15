"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Mail } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminFeedback() {
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/feedback")
      .then((res) => setFeedback(res.data.data || []))
      .catch(() => setFeedback([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Feedback Reports" subtitle="View all student feedback across lab sessions">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : feedback.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No feedback received yet.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Lab Session</TableHead>
                <TableHead className="w-1/5">Rating</TableHead>
                <TableHead className="w-1/4">Comments</TableHead>
                <TableHead className="w-1/4">Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {feedback.map((f) => (
                <TableRow key={f.id}>
                  <TableCell className="font-medium">{f.studentName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{f.sessionTitle}</TableCell>
                  <TableCell className="text-sm font-medium">{f.rating || 0} / 5</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{f.comments || "—"}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{f.createdAt}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
