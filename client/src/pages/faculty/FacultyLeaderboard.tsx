"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, BarChart3 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function FacultyLeaderboard() {
  const [loading, setLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<any[]>([]);

  useEffect(() => {
    api.get("/faculty/leaderboard")
      .then((res) => setLeaderboard(res.data.data || []))
      .catch(() => setLeaderboard([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Class Leaderboard" subtitle="Student rankings for your courses">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : leaderboard.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No leaderboard data available.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-1/6">Rank</TableHead>
                <TableHead>Student</TableHead>
                <TableHead className="w-1/5">Registration</TableHead>
                <TableHead className="w-1/5">Score</TableHead>
                <TableHead className="w-1/5">Problems Solved</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leaderboard.map((s, i) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">
                    <Badge variant="secondary">#{i + 1}</Badge>
                  </TableCell>
                  <TableCell className="font-medium">{s.fullName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{s.registrationNumber}</TableCell>
                  <TableCell className="text-sm font-medium">{s.totalScore || 0}</TableCell>
                  <TableCell className="text-sm font-medium">{s.problemsSolved || 0}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
