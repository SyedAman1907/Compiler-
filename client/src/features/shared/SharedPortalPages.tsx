import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Award, Bell, Bookmark, CheckCheck, MessageSquare, Trophy } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState, ErrorState } from "@/components/feedback/States";
import { DataTable } from "@/components/tables/DataTable";
import {
  DiscussionFeedSkeleton,
  LeaderboardSkeleton,
  NotificationSkeleton,
} from "@/components/skeletons/Skeletons";

export function NotificationsPage() {
  const queryClient = useQueryClient();

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["notifications"],
    queryFn: async () => {
      const res = await api.get("/notifications");
      return res.data?.data?.notifications || res.data?.data || [];
    },
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.patch(`/notifications/${id}/read`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    },
  });

  const markAllMutation = useMutation({
    mutationFn: async () => {
      await api.post("/notifications/read-all");
    },
    onSuccess: () => {
      toast.success("All notifications marked as read");
      queryClient.invalidateQueries({ queryKey: ["notifications"] });
      queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    },
  });

  if (isLoading) return <NotificationSkeleton />;
  if (isError) return <ErrorState title="Failed to load notifications" onRetry={() => refetch()} />;

  const list = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Bell className="h-5 w-5 text-accent" />
            Notifications
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Laboratory sessions, contests, and discussion activity updates
          </p>
        </div>
        {list.some((n: any) => !n.isRead) && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => markAllMutation.mutate()}
            disabled={markAllMutation.isPending}
          >
            <CheckCheck className="h-3.5 w-3.5 mr-1.5" />
            Mark All Read
          </Button>
        )}
      </div>

      {list.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="You're all caught up"
          description="No notifications have been delivered yet."
        />
      ) : (
        <div className="space-y-2">
          {list.map((n: any) => (
            <div
              key={n.id}
              className={`rounded-md border p-4 flex items-start justify-between gap-3 ${
                n.isRead ? "border-border bg-card" : "border-accent/50 bg-accent/5"
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-semibold">{n.title}</p>
                  {!n.isRead && <StatusBadge label="Unread" variant="accent" />}
                </div>
                <p className="text-xs text-muted-foreground">{n.content}</p>
                <p className="text-[11px] text-muted-foreground">
                  {new Date(n.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                </p>
              </div>
              {!n.isRead && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => markReadMutation.mutate(n.id)}
                >
                  Mark read
                </Button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function AcademicLeaderboardPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["academic-leaderboard"],
    queryFn: async () => {
      const res = await api.get("/leaderboard/global");
      return res.data?.data?.leaderboard || res.data?.data || [];
    },
  });

  if (isLoading) return <LeaderboardSkeleton />;
  if (isError) return <ErrorState title="Failed to load leaderboard" onRetry={() => refetch()} />;

  const entries = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <Trophy className="h-5 w-5 text-accent" />
          Academic & Coding Leaderboard
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Rankings based on verified problem solving and laboratory performance
        </p>
      </div>
      <DataTable
        columns={[
          { key: "rank", header: "Rank", render: (r: any, ) => <span className="font-bold">#{r.rank || "-"}</span> },
          {
            key: "reg",
            header: "Registration No",
            render: (r: any) => <span className="font-mono text-xs">{r.registrationNumber || r.user?.registrationNumber || "-"}</span>,
          },
          { key: "name", header: "Student", render: (r: any) => r.fullName || r.user?.fullName || "Student" },
          { key: "solved", header: "Solved", render: (r: any) => r.solvedCount ?? r.problemsSolved ?? 0 },
          { key: "score", header: "Score", render: (r: any) => <span className="font-semibold">{r.totalScore ?? r.score ?? 0}</span> },
        ]}
        data={entries.map((e: any, idx: number) => ({ ...e, rank: e.rank || idx + 1 }))}
        rowKey={(r: any) => r.userId || r.id || String(r.rank)}
        emptyTitle="No leaderboard rankings yet"
        emptyDescription="Rankings populate as students complete laboratory and contest submissions."
      />
    </div>
  );
}

export function CommunityLeaderboardPage() {
  const [tab, setTab] = useState<"leetcode" | "contests" | "community">("leetcode");
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["community-leaderboard-tabs", tab, page],
    queryFn: async () => {
      const endpoint =
        tab === "leetcode"
          ? `/portal/leaderboard/leetcode?page=${page}&limit=25`
          : tab === "contests"
          ? `/portal/leaderboard/contests?page=${page}&limit=25`
          : `/portal/leaderboard/community?page=${page}&limit=25`;
      const res = await api.get(endpoint);
      return res.data.data;
    },
  });

  if (isLoading) return <LeaderboardSkeleton />;
  if (isError || !data) {
    return <ErrorState title="Failed to load community leaderboard" onRetry={() => refetch()} />;
  }

  // LeetCode tab returns { ranked, unranked, viewerPosition, pagination }
  // Contests/Community tabs return { entries, pagination }
  let entries: any[] = [];
  let pagination = data.pagination || { page: 1, totalPages: 1, total: 0 };

  if (tab === "leetcode" && data.ranked) {
    const ranked: any[] = data.ranked || [];
    const unranked: any[] = data.unranked || [];
    entries = [
      ...ranked.map((r: any) => ({ ...r, section: "linked" as const })),
      ...unranked.map((r: any) => ({ ...r, section: "unlinked" as const })),
    ];
    pagination = {
      ...pagination,
      total: (data.pagination as any)?.linkedCount ?? ranked.length,
    };
  } else {
    entries = data.entries || [];
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Award className="h-5 w-5 text-accent" />
            Community &amp; Coding Leaderboards
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            LeetCode public profile rankings, completed contest standings, and discussion contributions (separate from lab marks)
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/discussions">Back to Discussions</Link>
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2 border-b pb-2">
        {(
          [
            { id: "leetcode", label: "LeetCode Leaderboard" },
            { id: "contests", label: "Contest Leaderboard" },
            { id: "community", label: "Community Contributions" },
          ] as const
        ).map((t) => (
          <Button
            key={t.id}
            size="sm"
            variant={tab === t.id ? "default" : "outline"}
            onClick={() => {
              setTab(t.id);
              setPage(1);
            }}
          >
            {t.label}
          </Button>
        ))}
      </div>

      {tab === "leetcode" && (
        <DataTable
          columns={[
            {
              key: "rank",
              header: "Rank",
              render: (r: any) => <span className="font-bold">{r.rank ? `#${r.rank}` : "—"}</span>,
            },
            { key: "reg", header: "Reg. No", render: (r: any) => <span className="font-mono text-xs">{r.registrationNumber || "-"}</span> },
            { key: "name", header: "Student", render: (r: any) => r.studentName },
            { key: "sec", header: "Section", render: (r: any) => r.section },
            {
              key: "lc",
              header: "LeetCode",
              render: (r: any) =>
                r.linked ? (
                  <span className="font-mono text-xs text-[#FF6D24]">@{r.leetcodeUsername}</span>
                ) : (
                  <span className="text-xs text-muted-foreground">Not Linked</span>
                ),
            },
            { key: "emh", header: "E / M / H", render: (r: any) => <span className="font-mono text-xs">{r.easySolved} / {r.mediumSolved} / {r.hardSolved}</span> },
            { key: "total", header: "Total", render: (r: any) => r.totalSolved },
            { key: "pts", header: "Points", render: (r: any) => <span className="font-semibold">{r.codingPoints}</span> },
            { key: "rating", header: "Rating", render: (r: any) => r.contestRating ?? "—" },
            {
              key: "status",
              header: "Status",
              render: (r: any) =>
                r.linked ? (
                  <div className="flex flex-col items-start gap-1">
                    {/* Linked profiles always render; verification only changes the badge. */}
                    <Badge variant={r.verified ? "default" : "secondary"} className="text-[10px]">
                      {r.verified ? "Verified" : "Unverified claim"}
                    </Badge>
                    {r.lastSyncStatus && (r.lastSyncStatus !== "SUCCESS" || r.isStale) && (
                      <Badge
                        variant="destructive"
                        className="text-[10px]"
                        title={r.lastSyncError || r.lastSyncStatus}
                      >
                        {r.lastSyncStatus}
                        {r.isStale ? " · stale" : ""}
                      </Badge>
                    )}
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">—</span>
                ),
            },
          ]}
          data={entries}
          rowKey={(r: any) => r.studentId}
          emptyTitle="No students found"
          emptyDescription="Official students will appear here once enrolled."
        />
      )}

      {tab === "contests" && (
        <DataTable
          columns={[
            { key: "rank", header: "Rank", render: (r: any) => <span className="font-bold">#{r.rank}</span> },
            { key: "reg", header: "Reg. No", render: (r: any) => <span className="font-mono text-xs">{r.registrationNumber || "-"}</span> },
            { key: "name", header: "Student", render: (r: any) => r.studentName },
            { key: "part", header: "Contests", render: (r: any) => r.contestsParticipated },
            { key: "pts", header: "Total Points", render: (r: any) => <span className="font-semibold">{r.totalContestPoints}</span> },
            { key: "best", header: "Best Rank", render: (r: any) => r.bestRank ?? "—" },
            { key: "avg", header: "Avg Score", render: (r: any) => r.avgPerformance },
          ]}
          data={entries}
          rowKey={(r: any) => r.studentId}
          emptyTitle="No contest standings yet"
          emptyDescription="Completed contest standings appear here automatically."
        />
      )}

      {tab === "community" && (
        <DataTable
          columns={[
            { key: "rank", header: "Rank", render: (r: any) => <span className="font-bold">#{r.rank}</span> },
            { key: "reg", header: "Reg. No", render: (r: any) => <span className="font-mono text-xs">{r.registrationNumber || "-"}</span> },
            { key: "name", header: "Student", render: (r: any) => r.studentName },
            { key: "topics", header: "Topics", render: (r: any) => r.topicsPosted },
            { key: "answers", header: "Answers", render: (r: any) => r.answersPosted },
            { key: "accepted", header: "Accepted", render: (r: any) => r.acceptedAnswers },
            { key: "pts", header: "Contribution Points", render: (r: any) => <span className="font-semibold">{r.contributionPoints}</span> },
          ]}
          data={entries}
          rowKey={(r: any) => r.studentId}
          emptyTitle="No community contributions yet"
          emptyDescription="Ask questions and submit verified answers in Discussions."
        />
      )}

      <div className="flex items-center justify-between text-xs text-muted-foreground pt-2">
        <span>
          Page {pagination.page} of {pagination.totalPages} ({pagination.total} official students)
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Previous
          </Button>
          <Button size="sm" variant="outline" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}

export function MyDiscussionsPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["my-discussions"],
    queryFn: async () => {
      const res = await api.get("/forum/my-topics");
      return res.data?.data || [];
    },
  });

  if (isLoading) return <DiscussionFeedSkeleton />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const topics = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <MessageSquare className="h-5 w-5 text-accent" />
            My Discussions
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">Topics and solution approaches you published</p>
        </div>
        <Button asChild variant="orange" size="sm">
          <Link to="/discussions/create">New Discussion</Link>
        </Button>
      </div>

      {topics.length === 0 ? (
        <EmptyState
          title="You haven't posted any discussions yet"
          description="Share a solution approach, ask a doubt, or start a technical discussion."
          action={
            <Button asChild variant="orange" size="sm">
              <Link to="/discussions/create">Create Discussion</Link>
            </Button>
          }
        />
      ) : (
        <div className="space-y-2.5">
          {topics.map((t: any) => (
            <Link
              key={t.id}
              to={`/discussions/${t.id}`}
              className="block rounded-md border border-border bg-card p-4 hover:border-accent/60 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{t.title}</h2>
                <StatusBadge label={t.category?.name || t.type} />
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {t.upvoteCount} upvotes • {t.answerCount} answers
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function MyBookmarksPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["my-bookmarks"],
    queryFn: async () => {
      const res = await api.get("/forum/bookmarks");
      return res.data?.data || [];
    },
  });

  if (isLoading) return <DiscussionFeedSkeleton />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const topics = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <Bookmark className="h-5 w-5 text-accent" />
          My Bookmarked Discussions
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">Saved technical posts and verified solutions</p>
      </div>

      {topics.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="No bookmarks yet"
          description="Bookmark useful discussions and solution explanations to revisit them quickly."
        />
      ) : (
        <div className="space-y-2.5">
          {topics.map((t: any) => (
            <Link
              key={t.id}
              to={`/discussions/${t.id}`}
              className="block rounded-md border border-border bg-card p-4 hover:border-accent/60 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{t.title}</h2>
                <StatusBadge label={t.category?.name || t.type} />
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                By {t.authorName || "Author"}{" "}
                {t.authorRegistrationNumber ? `(${t.authorRegistrationNumber})` : ""} •{" "}
                {t.upvoteCount} upvotes • {t.answerCount} answers
              </p>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
