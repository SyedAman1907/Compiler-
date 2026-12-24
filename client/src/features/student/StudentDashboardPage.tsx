import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Award,
  Bell,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Code2,
  FlaskConical,
  MessageSquare,
  Terminal,
  Trophy,
} from "lucide-react";
import { api } from "@/services/api";
import { formatFacultyName } from "@/lib/formatters";
import { DashboardSkeleton } from "@/components/skeletons/Skeletons";
import { EmptyState, ErrorState } from "@/components/feedback/States";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { ActivityHeatmap } from "@/components/ActivityHeatmap";

export function StudentDashboardPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["student-dashboard"],
    queryFn: async () => {
      const res = await api.get("/portal/student/dashboard");
      return res.data.data;
    },
  });

  const { data: activityData } = useQuery({
    queryKey: ["student-activity-heatmap"],
    queryFn: async () => {
      const res = await api.get("/portal/student/activity-heatmap");
      return res.data.data;
    },
    enabled: Boolean(data), // only fetch after dashboard loads
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Could not load student dashboard"
        description="Failed to retrieve your academic records from the server."
        onRetry={() => refetch()}
      />
    );
  }

  const { student, laboratories, stats, todaySessions, upcomingSessions, notifications } = data;
  const heatmap = activityData || {
    days: [],
    totalSubmissions: 0,
    totalAccepted: 0,
    activeDays: 0,
    currentStreak: 0,
    longestStreak: 0,
  };

  return (
    <div className="space-y-6">
      {/* Personalized Campus Welcome Banner */}
      <div className="relative overflow-hidden rounded-xl border border-[#064E3B]/25 bg-[#063D32] text-white shadow-sm min-h-[116px]">
        <picture className="pointer-events-none absolute inset-0">
          <source srcSet="/assets/campus/campus-1.webp" type="image/webp" />
          <img
            src="/assets/campus/campus-1.jpg"
            alt="RGMCET Campus"
            loading="eager"
            decoding="async"
            className="h-full w-full object-cover object-center"
          />
        </picture>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#063D32]/95 via-[#063D32]/72 via-55% to-transparent" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 px-5 py-5">
          <div className="max-w-xl">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
              RGMCET • Dept. of CSE • Code · Learn · Practice · Compete
            </p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight mt-0.5 text-white drop-shadow-sm">
              Welcome, {student.fullName}
            </h1>
            <p className="text-xs text-emerald-50 mt-1 drop-shadow-sm">
              {student.registrationNumber} • {student.department || "CSE"} • Year {student.year} Sem {student.semester} • Section {student.section || "-"} • Group {student.group}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button asChild variant="secondary" size="sm" className="bg-white/95 text-[#063D32] hover:bg-white shadow-sm">
              <Link
                to="/student/compiler"
                onClick={() => {
                  try { void document.documentElement.requestFullscreen?.(); } catch {}
                }}
              >
                <Terminal className="h-3.5 w-3.5 mr-1.5" />
                Open Compiler
              </Link>
            </Button>
            <Button asChild variant="orange" size="sm" className="shadow-sm">
              <Link to="/student/practice">
                <BookOpen className="h-3.5 w-3.5 mr-1.5" />
                Practice Problems
              </Link>
            </Button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-md border border-border bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Programs Solved</span>
            <Code2 className="h-4 w-4 text-accent" />
          </div>
          <p className="text-2xl font-bold">{stats.programsSolved}</p>
          <p className="text-xs text-muted-foreground">
            {stats.totalSubmissions} total submissions • {stats.practiceSolved} practice
          </p>
        </div>

        <div className="rounded-md border border-border bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Lab Attendance</span>
            <CalendarCheck className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-2xl font-bold">{stats.attendancePercentage}%</p>
          <p className="text-xs text-muted-foreground">
            {stats.attendanceCount} of {stats.totalSessionsAttended} recorded sessions
          </p>
        </div>

        <div className="rounded-md border border-border bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Laboratory Marks</span>
            <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-2xl font-bold">
            {stats.totalMarks}
            {stats.maxMarks > 0 ? (
              <span className="text-sm font-normal text-muted-foreground"> / {stats.maxMarks}</span>
            ) : null}
          </p>
          <p className="text-xs text-muted-foreground">Official lab assessment score</p>
        </div>

        <div className="rounded-md border border-border bg-card p-4 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Community Score</span>
            <Award className="h-4 w-4 text-accent" />
          </div>
          <p className="text-2xl font-bold">{stats.communityPoints}</p>
          <p className="text-xs text-muted-foreground">
            <Link to="/discussions" className="hover:underline">
              Contribute in Discussions →
            </Link>
          </p>
        </div>
      </div>

      {/* Continue Coding */}
      {(() => {
        let savedLang = "PYTHON";
        try {
          const prefs = JSON.parse(localStorage.getItem("rgmcse-compiler-layout-v2") || "{}");
          if (prefs.language) savedLang = prefs.language;
        } catch {}
        return (
          <div className="rounded-md border border-border bg-card p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-semibold uppercase tracking-wide text-accent">Continue Coding</div>
              <p className="text-sm font-semibold">RGMCSE Interactive Workspace ({savedLang})</p>
              <p className="text-xs text-muted-foreground">
                {stats.programsSolved} solved • {stats.totalSubmissions} submissions • Autosaved locally
              </p>
            </div>
            <Button asChild variant="orange" size="sm">
              <Link
                to="/student/compiler"
                onClick={() => {
                  try { void document.documentElement.requestFullscreen?.(); } catch {}
                }}
              >
                Continue Coding →
              </Link>
            </Button>
          </div>
        );
      })()}

      {/* Activity Heatmap */}
      <div className="lg:col-span-1 rounded-md border border-border bg-card p-4">
        <ActivityHeatmap
          data={heatmap.days || []}
          totalSubmissions={heatmap.totalSubmissions || 0}
          totalAccepted={heatmap.totalAccepted || 0}
          activeDays={heatmap.activeDays || 0}
          currentStreak={heatmap.currentStreak || 0}
          longestStreak={heatmap.longestStreak || 0}
        />
      </div>

      {/* Assigned Laboratories & Faculty */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-md border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-accent" />
              Assigned Laboratories & Faculty
            </h2>
            <Link to="/student/labs" className="text-xs font-medium text-muted-foreground hover:text-foreground">
              View All →
            </Link>
          </div>

          {laboratories.length === 0 ? (
            <EmptyState
              title="No laboratory allocations found"
              description="Contact your department HOD if your lab allocations are missing."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {laboratories.map((lab: any) => (
                <div
                  key={lab.id}
                  className="rounded-md border border-border bg-background p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <StatusBadge label={lab.subjectCode} variant="accent" />
                    <span className="text-xs text-muted-foreground">Group {lab.group}</span>
                  </div>
                  <p className="text-sm font-semibold">{lab.subjectName}</p>
                  <p className="text-xs text-muted-foreground">
                    Faculty:{" "}
                    <span className="font-medium text-foreground">
                      {formatFacultyName(lab.faculty?.title, lab.faculty?.fullName) || lab.faculty?.employeeId}
                    </span>
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Sessions */}
          <div className="pt-2 border-t border-border space-y-2.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Today & Upcoming Lab Sessions
            </h3>
            {todaySessions.length === 0 && upcomingSessions.length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">
                No laboratory sessions are scheduled yet for your section.
              </p>
            ) : (
              <div className="space-y-2">
                {[...todaySessions, ...upcomingSessions].slice(0, 4).map((s: any) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded border border-border px-3 py-2 text-xs"
                  >
                    <div>
                      <p className="font-medium">{s.title}</p>
                      <p className="text-muted-foreground">
                        {s.subject?.name} • {new Date(s.scheduledStartAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                      </p>
                    </div>
                    <StatusBadge label={s.status} variant={s.status === "ACTIVE" ? "success" : "neutral"} dot />
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Recent Notifications & Quick Links */}
        <div className="rounded-md border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Bell className="h-4 w-4 text-muted-foreground" />
              Recent Notifications
            </h2>
            <Link to="/notifications" className="text-xs text-muted-foreground hover:text-foreground">
              All →
            </Link>
          </div>

          {notifications.length === 0 ? (
            <EmptyState
              title="No new notifications"
              description="Announcements, lab starts, and discussion replies appear here."
              className="py-6"
            />
          ) : (
            <div className="space-y-2">
              {notifications.map((n: any) => (
                <div key={n.id} className="rounded border border-border p-2.5 text-xs space-y-0.5">
                  <p className="font-medium">{n.title}</p>
                  <p className="text-muted-foreground line-clamp-2">{n.content}</p>
                </div>
              ))}
            </div>
          )}

          <div className="pt-2 border-t border-border space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Quick Access
            </p>
            <div className="grid grid-cols-2 gap-2">
              <Button asChild variant="outline" size="sm" className="justify-start">
                <Link to="/discussions">
                  <MessageSquare className="h-3.5 w-3.5 mr-1.5" />
                  Discussions
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="justify-start">
                <Link to="/student/contests">
                  <Trophy className="h-3.5 w-3.5 mr-1.5" />
                  Contests
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
