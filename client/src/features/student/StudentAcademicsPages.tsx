import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "@/services/api";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { StatusBadge } from "@/components/ui/status-badge";
import { ErrorState, EmptyState } from "@/components/feedback/States";
import { TableSkeleton } from "@/components/skeletons/Skeletons";
import { ActivityHeatmap } from "@/components/ActivityHeatmap";

export function StudentAttendancePage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["student-academics"],
    queryFn: async () => {
      const res = await api.get("/portal/student/academics");
      return res.data.data;
    },
  });

  if (isLoading) return <TableSkeleton rows={6} cols={4} />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const attendance = data?.attendance || [];
  const columns: Column<any>[] = [
    {
      key: "session",
      header: "Lab Session",
      render: (r) => (
        <div>
          <p className="font-medium">{r.labSchedule?.title || "Session"}</p>
          <p className="text-xs text-muted-foreground">{r.labSchedule?.subject?.name}</p>
        </div>
      ),
    },
    {
      key: "date",
      header: "Date (IST)",
      render: (r) =>
        r.labSchedule?.scheduledStartAt
          ? new Date(r.labSchedule.scheduledStartAt).toLocaleString("en-IN", {
              timeZone: "Asia/Kolkata",
            })
          : "-",
    },
    {
      key: "checkin",
      header: "Check-in Time",
      render: (r) =>
        r.checkInAt
          ? new Date(r.checkInAt).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })
          : "Not checked in",
    },
    {
      key: "status",
      header: "Status",
      render: (r) => (
        <StatusBadge
          label={r.status}
          variant={
            r.status === "PRESENT"
              ? "success"
              : r.status === "LATE"
              ? "warning"
              : r.status === "ABSENT"
              ? "danger"
              : "neutral"
          }
          dot
        />
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Laboratory Attendance</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Verified check-in records across your assigned laboratory sessions
        </p>
      </div>
      <DataTable
        columns={columns}
        data={attendance}
        rowKey={(r) => r.id}
        emptyTitle="No attendance records yet"
        emptyDescription="Attendance is recorded once you check in to an active laboratory session."
      />
    </div>
  );
}

export function StudentPerformancePage() {
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["student-academics", selectedYear],
    queryFn: async () => {
      const res = await api.get("/portal/student/academics");
      return res.data.data;
    },
  });

  if (isLoading) return <TableSkeleton rows={6} cols={4} />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const scores = data?.scores || [];
  const submissions = data?.submissions || [];
  const heatmap = data?.heatmap || {
    year: selectedYear,
    totalSubmissions: 0,
    activeDays: 0,
    maxDailyCount: 1,
    days: [],
  };
  const streak = data?.streak || { currentStreak: 0, longestStreak: 0 };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Academic Performance & Marks</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Official laboratory scores, activity heatmap, and recent coding submissions
        </p>
      </div>

      {/* Activity Heatmap Section */}
      <ActivityHeatmap
        data={heatmap.days || []}
        year={heatmap.year || selectedYear}
        totalSubmissions={heatmap.totalSubmissions || 0}
        totalAccepted={heatmap.totalAccepted || 0}
        activeDays={heatmap.activeDays || 0}
        longestStreak={streak.longestStreak || 0}
        currentStreak={streak.currentStreak || 0}
        onYearChange={setSelectedYear}
      />

      <div className="space-y-3">
        <h2 className="text-sm font-semibold">Laboratory Marks</h2>
        {scores.length === 0 ? (
          <EmptyState
            title="No laboratory marks recorded yet"
            description="Scores are calculated automatically from verified test case results during lab sessions."
          />
        ) : (
          <DataTable
            columns={[
              {
                key: "lab",
                header: "Laboratory Session",
                render: (s: any) => (
                  <div>
                    <p className="font-medium">{s.labSchedule?.title || "Lab"}</p>
                    <p className="text-xs text-muted-foreground">{s.labSchedule?.subject?.name}</p>
                  </div>
                ),
              },
              { key: "score", header: "Best Score", render: (s: any) => <span className="font-semibold">{s.bestScore}</span> },
              { key: "attempts", header: "Submissions", render: (s: any) => s.submissionCount },
              {
                key: "updated",
                header: "Last Submitted",
                render: (s: any) =>
                  s.lastSubmittedAt
                    ? new Date(s.lastSubmittedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                    : "-",
              },
            ]}
            data={scores}
            rowKey={(s: any) => s.id}
          />
        )}
      </div>

      <div className="space-y-3">
        <h2 className="text-sm font-semibold">Recent Submissions</h2>
        <DataTable
          columns={[
            {
              key: "problem",
              header: "Problem",
              render: (sub: any) => sub.problem?.title || "Practice / Custom",
            },
            { key: "lang", header: "Language", render: (sub: any) => <StatusBadge label={sub.language} /> },
            {
              key: "status",
              header: "Verdict",
              render: (sub: any) => (
                <StatusBadge
                  label={sub.status}
                  variant={sub.status === "ACCEPTED" ? "success" : sub.status === "QUEUED" ? "info" : "danger"}
                />
              ),
            },
            { key: "score", header: "Score", render: (sub: any) => sub.score },
            {
              key: "time",
              header: "Submitted",
              render: (sub: any) =>
                new Date(sub.submittedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
            },
          ]}
          data={submissions}
          rowKey={(sub: any) => sub.id}
          emptyTitle="No submissions yet"
          emptyDescription="Submit code in Practice Problems or Laboratory sessions to track your progress."
        />
      </div>
    </div>
  );
}
