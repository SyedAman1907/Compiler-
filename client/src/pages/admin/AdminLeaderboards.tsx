"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, BarChart3 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminLeaderboards() {
  const [loading, setLoading] = useState(true);
  const [leaderboards, setLeaderboards] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/leaderboards")
      .then((res) => setLeaderboards(res.data.data || []))
      .catch(() => setLeaderboards([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="All Leaderboards" subtitle="View leaderboards across all courses and contests">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : leaderboards.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No leaderboards found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Course / Contest</TableHead>
                <TableHead>Top Student</TableHead>
                <TableHead className="w-1/5">Score</TableHead>
                <TableHead className="w-1/5">Participants</TableHead>
                <TableHead className="w-1/4">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaderboards.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="font-medium">{l.title}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{l.topStudent}</TableCell>
                  <TableCell className="text-sm font-medium">{l.topScore}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{l.participants}</TableCell>
                  <TableCell>
                    <Badge variant="secondary">{l.status}</Badge>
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
