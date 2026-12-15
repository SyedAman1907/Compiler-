import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Award, Bell, Bookmark, CheckCheck, MessageSquare, Trophy } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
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
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["community-leaderboard"],
    queryFn: async () => {
      const res = await api.get("/forum/leaderboard");
      return res.data.data;
    },
  });

  if (isLoading) return <LeaderboardSkeleton />;
  if (isError || !data) {
    return <ErrorState title="Failed to load community leaderboard" onRetry={() => refetch()} />;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Award className="h-5 w-5 text-accent" />
            Community Contribution Leaderboard
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Points earned from helpful discussions, accepted answers, and faculty-verified solutions (separate from lab marks)
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/discussions">Back to Discussions</Link>
        </Button>
      </div>

      {data.myEntry && (
        <div className="rounded-md border border-accent/40 bg-accent/10 p-4 flex items-center justify-between text-sm">
          <div>
            <p className="font-semibold">Your Community Position</p>
            <p className="text-xs text-muted-foreground">
              {data.myEntry.fullName} {data.myEntry.registrationNumber ? `(${data.myEntry.registrationNumber})` : ""}
            </p>
          </div>
          <div className="text-right">
            <p className="text-lg font-bold">Rank #{data.myEntry.rank}</p>
            <p className="text-xs font-medium">{data.myEntry.points} points</p>
          </div>
        </div>
      )}

      <DataTable
        columns={[
          { key: "rank", header: "Rank", render: (r: any) => <span className="font-bold">#{r.rank}</span> },
          {
            key: "reg",
            header: "Registration No",
            render: (r: any) => <span className="font-mono text-xs">{r.registrationNumber || "-"}</span>,
          },
          { key: "name", header: "Contributor", render: (r: any) => r.fullName },
          { key: "role", header: "Role", render: (r: any) => <StatusBadge label={r.role} /> },
          { key: "points", header: "Points", render: (r: any) => <span className="font-semibold">{r.points}</span> },
        ]}
        data={data.top || []}
        rowKey={(r: any) => r.userId}
        emptyTitle="No community points recorded yet"
        emptyDescription="Start asking doubts, sharing solution approaches, and answering questions to earn community points."
      />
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
