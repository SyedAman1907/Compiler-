"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function StudentLeaderboard() {
  const [loading, setLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<any[]>([]);
  const [myRank, setMyRank] = useState<any>(null);

  useEffect(() => {
    api.get("/student/leaderboard")
      .then((res) => {
        const data = res.data.data || {};
        setLeaderboard(data.topFive || []);
        setMyRank(data.myRank || null);
      })
      .catch(() => { setLeaderboard([]); setMyRank(null); })
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Leaderboard" subtitle="Top 5 students and your personal rank">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">Top 5 Students</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : leaderboard.length === 0 ? (
              <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
                No leaderboard data available.
              </div>
            ) : (
              <div className="space-y-2">
                {leaderboard.map((entry, i) => (
                  <div key={entry.id} className="flex items-center gap-3 p-3 rounded border border-border">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-xs font-bold text-dark-espresso">
                      #{i + 1}
                    </div>
                    <div className="flex-1">
                      <div className="text-sm font-medium text-dark-espresso">{entry.fullName || "Student"}</div>
                      <div className="text-xs text-muted-foreground">{entry.registrationNumber || ""}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-dark-espresso">{entry.totalScore || 0}</div>
                      <div className="text-xs text-muted-foreground">{entry.problemsSolved || 0} solved</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">Your Rank</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-center py-8">
              <div className="text-2xl font-bold text-dark-espresso">{myRank?.rank || "—"}</div>
              <p className="text-sm text-muted-foreground">Your overall position</p>
              <div className="mt-4 space-y-2 text-left">
                <div className="flex justify-between">
                  <span className="text-xs text-muted-foreground">Problems Solved</span>
                  <span className="text-sm font-medium text-dark-espresso">{myRank?.problemsSolved || 0}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-xs text-muted-foreground">Total Score</span>
                  <span className="text-sm font-medium text-dark-espresso">{myRank?.totalScore || 0}</span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
