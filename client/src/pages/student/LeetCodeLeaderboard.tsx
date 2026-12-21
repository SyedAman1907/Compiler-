"use client";

import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";

export function LeetCodeLeaderboard() {
  const { data, isLoading } = useQuery({
    queryKey: ["leetcode-leaderboard"],
    queryFn: async () => {
      const res = await api.get("/portal/leaderboard/leetcode");
      return res.data.data;
    },
  });

  if (isLoading) return <div className="p-4">Loading LeetCode leaderboard...</div>;

  const ranked = data?.ranked || [];
  const unranked = data?.unranked || [];
  const viewerPosition = data?.viewerPosition || null;
  const scoring = data?.scoring || { easy: 1, medium: 3, hard: 5 };

  return (
    <PageShell title="LeetCode Leaderboard" subtitle="Real LeetCode synchronization statistics">
      <div className="max-w-6xl mx-auto">
        {/* Scoring info */}
        <div className="mb-6 p-3 bg-muted rounded-lg border border-border">
          <p className="text-sm text-muted-foreground">
            Scoring: Easy {scoring.easy} pt • Medium {scoring.medium} pt • Hard {scoring.hard} pt
            &nbsp;|&nbsp; Ranked by total solved → hard → medium → easy → registration number
          </p>
        </div>

        {/* Viewer position */}
        {viewerPosition && viewerPosition.section === "linked" && viewerPosition.rank && (
          <div className="mb-6 p-3 bg-blue-50 border border-blue-100 rounded-lg">
            <p className="text-sm text-blue-800">
              Your position: <strong>#{viewerPosition.rank}</strong> (Linked)
            </p>
          </div>
        )}

        {/* Ranked section */}
        <div className="space-y-6">
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="h-5 w-5 rounded-full bg-accent text-dark-espresso flex items-center justify-center text-xs">1</span>
            Ranked (Linked Accounts)
          </h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Rank</TableHead>
                <TableHead>Registration No</TableHead>
                <TableHead>Student Name</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Group</TableHead>
                <TableHead>LeetCode Username</TableHead>
                <TableHead>Easy</TableHead>
                <TableHead>Medium</TableHead>
                <TableHead>Hard</TableHead>
                <TableHead>Total</TableHead>
                <TableHead>Points</TableHead>
                <TableHead>Contest Rating</TableHead>
                <TableHead>Last Synced</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ranked.map((entry: any, idx: number) => (
                <TableRow key={entry.studentId || idx}>
                  <TableCell className="font-mono text-xs font-semibold">{entry.rank}</TableCell>
                  <TableCell className="font-mono text-xs">{entry.registrationNumber}</TableCell>
                  <TableCell className="text-sm">{entry.studentName}</TableCell>
                  <TableCell className="text-sm">{entry.section}</TableCell>
                  <TableCell className="text-sm">{entry.group}</TableCell>
                  <TableCell className="text-sm font-mono">{entry.leetcodeUsername}</TableCell>
                  <TableCell className="text-sm">{entry.easySolved}</TableCell>
                  <TableCell className="text-sm">{entry.mediumSolved}</TableCell>
                  <TableCell className="text-sm">{entry.hardSolved}</TableCell>
                  <TableCell className="text-sm font-semibold">{entry.totalSolved}</TableCell>
                  <TableCell className="text-sm">{entry.codingPoints}</TableCell>
                  <TableCell className="text-sm">{entry.contestRating ?? "—"}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {entry.lastSyncedAt ? new Date(entry.lastSyncedAt).toLocaleDateString() : "Never"}
                  </TableCell>
                  <TableCell>
                    <Badge variant={entry.verified ? "default" : "secondary"}>
                      {entry.verified ? "Verified" : "Unverified"}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {ranked.length === 0 && (
                <TableRow>
                  <TableCell colSpan={14} className="text-center py-4 text-muted-foreground">
                    No linked LeetCode accounts found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>

          {/* Unranked section */}
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="h-5 w-5 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs">–</span>
            Not Linked & Unranked
          </h2>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Registration No</TableHead>
                <TableHead>Student Name</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Group</TableHead>
                <TableHead>LeetCode Username</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {unranked.map((entry: any) => (
                <TableRow key={entry.studentId}>
                  <TableCell className="font-mono text-xs">{entry.registrationNumber}</TableCell>
                  <TableCell className="text-sm">{entry.studentName}</TableCell>
                  <TableCell className="text-sm">{entry.section}</TableCell>
                  <TableCell className="text-sm">{entry.group}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">Not Linked</TableCell>
                  <TableCell>
                    <Badge variant="outline">Unranked</Badge>
                  </TableCell>
                </TableRow>
              ))}
              {unranked.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-4 text-muted-foreground">
                    All official students have linked accounts.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>

          {viewerPosition && viewerPosition.section === "unlinked" && (
            <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg mt-4">
              <p className="text-sm text-blue-800">
                You are in the unranked section. Link your LeetCode account to appear in rankings.
              </p>
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}
