"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell } from "@/components/PageShell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/services/api";

const PAGE_SIZE = 25;

interface SyncIssue {
  label: string;
  detail?: string;
}

/** Requirement: sync failures must be visible, never silently rendered as zeros. */
function syncIssue(entry: any): SyncIssue | null {
  const status = String(entry?.lastSyncStatus || "NEVER");
  const stale = Boolean(entry?.isStale);
  if (status === "SUCCESS" && !stale) return null;
  if (status === "NEVER") return { label: "Never synced" };
  const label = status === "RATE_LIMITED" || status === "BLOCKED" ? `Sync ${status}` : `Sync ${status}`;
  return { label: stale ? `${label} · stale` : label, detail: entry?.lastSyncError || undefined };
}

export function LeetCodeLeaderboard() {
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["leetcode-leaderboard", page],
    queryFn: async () => {
      const res = await api.get(
        `/portal/leaderboard/leetcode?page=${page}&limit=${PAGE_SIZE}`
      );
      return res.data.data;
    },
    placeholderData: (prev) => prev,
  });

  if (isLoading) return <div className="p-4">Loading LeetCode leaderboard...</div>;

  if (isError || !data) {
    return (
      <PageShell title="LeetCode Leaderboard" subtitle="Real LeetCode synchronization statistics">
        <div className="p-4 border border-destructive/30 rounded-lg bg-destructive/5 text-sm text-destructive">
          Failed to load the LeetCode leaderboard.
          <Button size="sm" variant="outline" className="ml-3" onClick={() => refetch()}>
            Retry
          </Button>
        </div>
      </PageShell>
    );
  }

  const ranked: any[] = data.ranked || [];
  const unranked: any[] = data.unranked || [];
  const viewerPosition = data.viewerPosition || null;
  const scoring = data.scoring || { easy: 1, medium: 3, hard: 5 };
  const pagination = data.pagination || { page: 1, limit: PAGE_SIZE, totalPages: 1, linkedCount: 0, unlinkedCount: 0 };

  const syncIssues = ranked.filter((r) => syncIssue(r));

  return (
    <PageShell title="LeetCode Leaderboard" subtitle="Real LeetCode synchronization statistics">
      <div className="max-w-6xl mx-auto">
        {/* Scoring + ordering info */}
        <div className="mb-6 p-3 bg-muted rounded-lg border border-border space-y-1">
          <p className="text-sm text-muted-foreground">
            Scoring: Easy {scoring.easy} pt • Medium {scoring.medium} pt • Hard {scoring.hard} pt
            &nbsp;|&nbsp; Ranked by total solved → hard → medium → easy → registration number
          </p>
          <p className="text-sm text-muted-foreground">
            Linked accounts are ranked first (globally sorted before pagination); official students
            without a linked LeetCode account are listed last, unranked.
          </p>
        </div>

        {/* Sync health */}
        {syncIssues.length > 0 && (
          <div className="mb-6 p-3 rounded-lg border border-warning/30 bg-warning/10">
            <p className="text-sm font-semibold text-warning">
              {syncIssues.length} linked account{syncIssues.length > 1 ? "s" : ""} could not be
              refreshed from LeetCode.
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              The numbers below are the last successful sync (never reset to zero). Hover a red badge
              for the exact error, or ask the student to press “Sync Now” on their profile page.
            </p>
          </div>
        )}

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
              {ranked.map((entry: any, idx: number) => {
                const issue = syncIssue(entry);
                return (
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
                      <div className="flex flex-col items-start gap-1">
                        {/* Linked profiles always render; verification only changes the badge. */}
                        <Badge variant={entry.verified ? "default" : "secondary"}>
                          {entry.verified ? "Verified" : "Unverified claim"}
                        </Badge>
                        {issue && (
                          <Badge
                            variant="destructive"
                            className="text-[10px]"
                            title={issue.detail || issue.label}
                          >
                            {issue.label}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
              {ranked.length === 0 && (
                <TableRow>
                  <TableCell colSpan={14} className="text-center py-4 text-muted-foreground">
                    No linked LeetCode accounts found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>

          {/* Pagination over the globally sorted linked list */}
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              Linked accounts {pagination.linkedCount === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1}–
              {Math.min(pagination.page * pagination.limit, pagination.linkedCount)} of {pagination.linkedCount}
              {" · "}Page {pagination.page} of {pagination.totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1 || isFetching}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={page >= pagination.totalPages || isFetching}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>

          {/* Unranked section — always rendered after the linked accounts */}
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <span className="h-5 w-5 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs">–</span>
            Not Linked & Unranked ({pagination.unlinkedCount})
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
                  <TableCell className="text-sm font-mono">
                    {entry.leetcodeUsername ? `@${entry.leetcodeUsername}` : "Not Linked"}
                  </TableCell>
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
