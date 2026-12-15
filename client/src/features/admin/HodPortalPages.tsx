import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  Download,
  FileSpreadsheet,
  FlaskConical,
  GraduationCap,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Upload,
  Users,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { DashboardSkeleton, TableSkeleton } from "@/components/skeletons/Skeletons";
import { EmptyState, ErrorState } from "@/components/feedback/States";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Progress } from "@/components/ui/progress";

export function HodDashboardPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hod-dashboard"],
    queryFn: async () => {
      const res = await api.get("/portal/hod/dashboard");
      return res.data.data;
    },
  });

  const { data: health } = useQuery({
    queryKey: ["system-health-details"],
    queryFn: async () => {
      try {
        const res = await api.get("/ready", { baseURL: "" });
        return res.data;
      } catch (err: any) {
        return err?.response?.data || { status: "degraded" };
      }
    },
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !data) {
    return <ErrorState title="Could not load HOD dashboard" onRetry={() => refetch()} />;
  }

  const { counts, groups, allocationsBySubject, recentAuditLogs } = data;
  const dobPct = counts.totalStudents
    ? Math.round((counts.dobConfigured / counts.totalStudents) * 100)
    : 0;
  const profilePct = counts.totalStudents
    ? Math.round((counts.profileCompleted / counts.totalStudents) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">HOD Administration Portal</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Institution-wide academic governance, credentials, and live laboratory oversight
          </p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/students">
              <Users className="h-3.5 w-3.5 mr-1.5" />
              Manage Students
            </Link>
          </Button>
          <Button asChild variant="orange" size="sm">
            <Link to="/admin/credential-import">
              <Upload className="h-3.5 w-3.5 mr-1.5" />
              Import DOB Credentials
            </Link>
          </Button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-md border border-border bg-card p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Official Students</span>
            <Users className="h-4 w-4 text-accent" />
          </div>
          <p className="text-2xl font-bold">{counts.totalStudents}</p>
          <p className="text-xs text-muted-foreground">
            {groups.map((g: any) => `Group ${g.group}: ${g.count}`).join(" • ")}
          </p>
        </div>

        <div className="rounded-md border border-border bg-card p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Laboratory Allocations</span>
            <FlaskConical className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-2xl font-bold">{counts.totalAllocations}</p>
          <p className="text-xs text-muted-foreground">
            {counts.totalFaculty} faculty • {allocationsBySubject.length} labs
          </p>
        </div>

        <div className="rounded-md border border-border bg-card p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Lab Sessions</span>
            <Activity className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="text-2xl font-bold">{counts.totalLabSessions}</p>
          <p className="text-xs text-muted-foreground">
            {counts.activeLabSessions} active • {counts.scheduledLabSessions} scheduled
          </p>
        </div>

        <div className="rounded-md border border-border bg-card p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Community & Moderation</span>
            <ShieldAlert className="h-4 w-4 text-accent" />
          </div>
          <p className="text-2xl font-bold">{counts.totalTopics}</p>
          <p className="text-xs text-muted-foreground">
            {counts.reportedTopics} pending reports • {counts.totalContests} contests
          </p>
        </div>
      </div>

      {/* Charts & Progress */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-md border border-border bg-card p-5 space-y-4">
          <h2 className="text-sm font-semibold">Subject-wise Laboratory Allocations</h2>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={allocationsBySubject}>
                <XAxis dataKey="subjectCode" tick={{ fontSize: 12 }} />
                <YAxis tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="count" fill="#FF6D24" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-md border border-border bg-card p-5 space-y-5">
          <h2 className="text-sm font-semibold">Onboarding & System Health</h2>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span>DOB Credentials Configured</span>
              <span className="font-semibold">
                {counts.dobConfigured} / {counts.totalStudents} ({dobPct}%)
              </span>
            </div>
            <Progress value={dobPct} className="h-2" />
          </div>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span>Contact Profiles Completed</span>
              <span className="font-semibold">
                {counts.profileCompleted} / {counts.totalStudents} ({profilePct}%)
              </span>
            </div>
            <Progress value={profilePct} className="h-2" />
          </div>

          <div className="pt-3 border-t border-border space-y-2 text-xs">
            <p className="font-semibold uppercase tracking-wider text-muted-foreground text-[11px]">
              Service Status
            </p>
            <div className="flex items-center justify-between">
              <span>PostgreSQL Database</span>
              <StatusBadge
                label={health?.checks?.database || "connected"}
                variant={health?.checks?.database === "disconnected" ? "danger" : "success"}
                dot
              />
            </div>
            <div className="flex items-center justify-between">
              <span>Redis / BullMQ Queue</span>
              <StatusBadge
                label={health?.checks?.queue || "checking"}
                variant={health?.checks?.queue === "connected" ? "success" : "warning"}
                dot
              />
            </div>
          </div>
        </div>
      </div>

      {/* Audit Logs */}
      <div className="rounded-md border border-border bg-card p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
            Recent Security & Audit Events
          </h2>
          <Link to="/admin/audit-logs" className="text-xs text-muted-foreground hover:text-foreground">
            View All →
          </Link>
        </div>
        {recentAuditLogs.length === 0 ? (
          <p className="text-xs text-muted-foreground">No recent audit events recorded.</p>
        ) : (
          <div className="divide-y divide-border text-xs">
            {recentAuditLogs.slice(0, 6).map((log: any) => (
              <div key={log.id} className="py-2 flex items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">{log.action}</span>{" "}
                  <span className="text-muted-foreground">on {log.resource}</span>{" "}
                  {log.actor && (
                    <span className="text-muted-foreground">by {log.actor.fullName}</span>
                  )}
                </div>
                <span className="text-muted-foreground shrink-0">
                  {new Date(log.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function HodStudentsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [confirmAction, setConfirmAction] = useState<{
    type: "toggle" | "revoke";
    student: any;
  } | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hod-students", page, search, group, statusFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "25");
      if (search.trim()) params.set("search", search.trim());
      if (group) params.set("group", group);
      if (statusFilter) params.set("isActive", statusFilter);
      const res = await api.get(`/portal/hod/students?${params.toString()}`);
      return res.data.data;
    },
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ regNo, isActive }: { regNo: string; isActive: boolean }) => {
      await api.patch(`/hod/students/${regNo}/status`, { isActive });
    },
    onSuccess: () => {
      toast.success("Student account status updated");
      queryClient.invalidateQueries({ queryKey: ["hod-students"] });
      setConfirmAction(null);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to update student status");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (regNo: string) => {
      await api.post(`/portal/hod/students/${regNo}/revoke-sessions`);
    },
    onSuccess: () => {
      toast.success("All active sessions revoked for student");
      setConfirmAction(null);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Could not revoke sessions");
    },
  });

  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const columns: Column<any>[] = [
    {
      key: "reg",
      header: "Reg Number",
      render: (s) => <span className="font-mono text-xs font-semibold">{s.registrationNumber}</span>,
    },
    { key: "name", header: "Student Name", render: (s) => s.fullName },
    {
      key: "academic",
      header: "Academic",
      render: (s) => (
        <span className="text-xs text-muted-foreground">
          Y{s.year}/S{s.semester} • Sec {s.section || "-"} • Grp {s.group}
        </span>
      ),
    },
    {
      key: "dob",
      header: "DOB Credential",
      render: (s) => (
        <StatusBadge
          label={s.dobConfigured ? "Configured" : "Missing"}
          variant={s.dobConfigured ? "success" : "warning"}
        />
      ),
    },
    {
      key: "profile",
      header: "Profile",
      render: (s) => (
        <StatusBadge
          label={s.profileCompleted ? "Completed" : "Pending"}
          variant={s.profileCompleted ? "info" : "neutral"}
        />
      ),
    },
    {
      key: "status",
      header: "Account",
      render: (s) => (
        <StatusBadge
          label={s.isActive ? "Active" : "Suspended"}
          variant={s.isActive ? "success" : "danger"}
          dot
        />
      ),
    },
    {
      key: "actions",
      header: "Actions",
      className: "text-right",
      render: (s) => (
        <div className="flex justify-end gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => setConfirmAction({ type: "revoke", student: s })}
            title="Revoke active sessions"
          >
            <KeyRound className="h-3 w-3 mr-1" />
            Revoke
          </Button>
          <Button
            type="button"
            variant={s.isActive ? "destructive" : "secondary"}
            size="sm"
            className="h-8 text-xs"
            onClick={() => setConfirmAction({ type: "toggle", student: s })}
          >
            {s.isActive ? "Suspend" : "Activate"}
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Student Management</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Official student master records (DOB values are never exposed in plaintext)
          </p>
        </div>
        <Button asChild variant="orange" size="sm">
          <Link to="/admin/credential-import">
            <Upload className="h-3.5 w-3.5 mr-1.5" />
            Import DOB Excel
          </Link>
        </Button>
      </div>

      <div className="flex flex-wrap gap-3">
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search reg number, name, or email..."
          className="w-full sm:w-72"
        />
        <select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by group"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Groups</option>
          <option value="A">Group A</option>
          <option value="B">Group B</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="true">Active</option>
          <option value="false">Suspended</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        data={data?.students || []}
        rowKey={(s) => s.id}
        loading={isLoading}
        page={data?.page || 1}
        totalPages={data?.totalPages || 1}
        totalItems={data?.total}
        onPageChange={setPage}
      />

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => !open && setConfirmAction(null)}
        title={
          confirmAction?.type === "revoke"
            ? "Revoke Active Sessions"
            : confirmAction?.student?.isActive
            ? "Suspend Student Account"
            : "Reactivate Student Account"
        }
        description={
          confirmAction?.type === "revoke"
            ? `Revoke all active login sessions for ${confirmAction?.student?.registrationNumber}?`
            : `Are you sure you want to ${
                confirmAction?.student?.isActive ? "suspend" : "reactivate"
              } ${confirmAction?.student?.registrationNumber}?`
        }
        variant={
          confirmAction?.type === "toggle" && confirmAction?.student?.isActive
            ? "destructive"
            : "default"
        }
        loading={toggleMutation.isPending || revokeMutation.isPending}
        onConfirm={() => {
          if (!confirmAction) return;
          if (confirmAction.type === "revoke") {
            revokeMutation.mutate(confirmAction.student.registrationNumber);
          } else {
            toggleMutation.mutate({
              regNo: confirmAction.student.registrationNumber,
              isActive: !confirmAction.student.isActive,
            });
          }
        }}
      />
    </div>
  );
}

export function HodAllocationsPage() {
  const [search, setSearch] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [group, setGroup] = useState("");
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hod-allocations", page, search, subjectCode, group],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "25");
      if (search.trim()) params.set("search", search.trim());
      if (subjectCode) params.set("subjectCode", subjectCode);
      if (group) params.set("group", group);
      const res = await api.get(`/portal/hod/allocations?${params.toString()}`);
      return res.data.data;
    },
  });

  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const columns: Column<any>[] = [
    {
      key: "reg",
      header: "Reg Number",
      render: (a) => <span className="font-mono text-xs font-semibold">{a.student.registrationNumber}</span>,
    },
    { key: "student", header: "Student", render: (a) => a.student.fullName },
    {
      key: "subject",
      header: "Laboratory",
      render: (a) => (
        <span className="text-xs">
          <StatusBadge label={a.subjectCode} variant="accent" className="mr-1.5" />
          {a.subjectName}
        </span>
      ),
    },
    { key: "group", header: "Group", render: (a) => `Group ${a.group}` },
    {
      key: "faculty",
      header: "Assigned Faculty",
      render: (a) => (
        <span className="text-xs font-medium">
          {a.faculty.title ? `${a.faculty.title} ` : ""}
          {a.faculty.fullName}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Official Laboratory Allocations</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Machine Learning & Cryptography and Network Security laboratory mappings
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search student or faculty..."
          className="w-full sm:w-72"
        />
        <select
          value={subjectCode}
          onChange={(e) => {
            setSubjectCode(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by subject"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Laboratories</option>
          <option value="ML">Machine Learning Lab (ML)</option>
          <option value="CNS">Cryptography & Network Security Lab (CNS)</option>
        </select>
        <select
          value={group}
          onChange={(e) => {
            setGroup(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by group"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Groups</option>
          <option value="A">Group A</option>
          <option value="B">Group B</option>
        </select>
      </div>

      <DataTable
        columns={columns}
        data={data?.allocations || []}
        rowKey={(a) => a.id}
        loading={isLoading}
        page={data?.page || 1}
        totalPages={data?.totalPages || 1}
        totalItems={data?.total}
        onPageChange={setPage}
      />
    </div>
  );
}

export function HodReportsPage() {
  const [downloading, setDownloading] = useState<string | null>(null);

  async function download(type: "students" | "allocations" | "community", format: "xlsx" | "pdf") {
    const key = `${type}-${format}`;
    setDownloading(key);
    try {
      const res = await api.get(`/portal/reports/export?type=${type}&format=${format}`, {
        responseType: "blob",
      });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `cynex-${type}-report.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Downloaded ${type} ${format.toUpperCase()} report`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to export report");
    } finally {
      setDownloading(null);
    }
  }

  const cards: Array<{
    type: "students" | "allocations" | "community";
    title: string;
    desc: string;
  }> = [
    {
      type: "students",
      title: "Student Master & Credential Status",
      desc: "Official 431 student roster with group, DOB configuration, and profile completion status.",
    },
    {
      type: "allocations",
      title: "Laboratory & Faculty Allocations",
      desc: "Complete 862 ML and CNS laboratory mappings across Group A and Group B.",
    },
    {
      type: "community",
      title: "Community & Discussion Analytics",
      desc: "Student and faculty discussion contribution points leaderboard.",
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5 text-accent" />
          Institution Academic Reports
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Generate and download verified Excel (.xlsx) and PDF (.pdf) institutional reports
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {cards.map((c) => (
          <div key={c.type} className="rounded-md border border-border bg-card p-5 space-y-3">
            <h2 className="text-sm font-semibold">{c.title}</h2>
            <p className="text-xs text-muted-foreground">{c.desc}</p>
            <div className="flex gap-2 pt-1">
              <Button
                type="button"
                variant="orange"
                size="sm"
                disabled={downloading !== null}
                onClick={() => download(c.type, "xlsx")}
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                {downloading === `${c.type}-xlsx` ? "..." : "Excel"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={downloading !== null}
                onClick={() => download(c.type, "pdf")}
              >
                <Download className="h-3.5 w-3.5 mr-1.5" />
                {downloading === `${c.type}-pdf` ? "..." : "PDF"}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function HodFacultyPage() {
  const queryClient = useQueryClient();
  const [reauthAction, setReauthAction] = useState<{
    type: "create" | "reset" | "suspend" | "activate";
    faculty: any;
  } | null>(null);
  const [adminPassword, setAdminPassword] = useState("");
  const [tempCred, setTempCred] = useState<{
    employeeId: string;
    fullName: string;
    email: string;
    temporaryPassword: string;
  } | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hod-faculty-credentials"],
    queryFn: async () => {
      const res = await api.get("/portal/hod/faculty-credentials");
      return res.data?.data || [];
    },
  });

  const actionMutation = useMutation({
    mutationFn: async () => {
      if (!reauthAction) return null;
      const { type, faculty } = reauthAction;
      if (type === "create") {
        const res = await api.post(`/portal/hod/faculty-credentials/${faculty.id}/create`, {
          adminPassword,
        });
        return { kind: "temp", payload: res.data.data };
      }
      if (type === "reset") {
        const res = await api.post(`/portal/hod/faculty-credentials/${faculty.id}/reset-password`, {
          adminPassword,
        });
        return { kind: "temp", payload: res.data.data };
      }
      await api.patch(`/portal/hod/faculty-credentials/${faculty.id}/status`, {
        adminPassword,
        active: type === "activate",
      });
      return { kind: "status" };
    },
    onSuccess: (res: any) => {
      setAdminPassword("");
      setReauthAction(null);
      queryClient.invalidateQueries({ queryKey: ["hod-faculty-credentials"] });
      if (res?.kind === "temp") {
        setTempCred(res.payload);
        toast.success("Temporary password generated (shown once)");
      } else {
        toast.success("Faculty account status updated");
      }
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Operation failed");
    },
  });

  const revokeMutation = useMutation({
    mutationFn: async (facultyId: string) => {
      await api.post(`/portal/hod/faculty-credentials/${facultyId}/revoke-sessions`);
    },
    onSuccess: () => {
      toast.success("Active faculty sessions revoked");
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Could not revoke sessions");
    },
  });

  if (isLoading) return <TableSkeleton rows={5} cols={6} />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const facultyList = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <GraduationCap className="h-5 w-5 text-accent" />
          Faculty Management & Credentials
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Official faculty directory, laboratory allocations, and secure credential administration
        </p>
      </div>

      {tempCred && (
        <div className="rounded-2xl border border-accent bg-accent/10 p-4 space-y-2 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-sm">
              One-Time Temporary Password — {tempCred.fullName} ({tempCred.employeeId})
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => setTempCred(null)}>
              Dismiss
            </Button>
          </div>
          <p className="text-muted-foreground">
            Email: <span className="font-mono text-foreground">{tempCred.email}</span> • Temporary Password:{" "}
            <span className="font-mono font-bold text-foreground select-all">{tempCred.temporaryPassword}</span>
          </p>
          <p className="text-[11px] text-muted-foreground">
            This password is shown only once and is not stored in plaintext. Share securely with the faculty member.
          </p>
        </div>
      )}

      <DataTable
        columns={[
          {
            key: "emp",
            header: "Faculty",
            render: (f: any) => (
              <div>
                <p className="font-semibold">{f.fullName}</p>
                <p className="text-xs text-muted-foreground font-mono">
                  {f.employeeId} • {f.email || "No email"}
                </p>
              </div>
            ),
          },
          {
            key: "labs",
            header: "Labs & Groups",
            render: (f: any) => (
              <div className="text-xs space-y-0.5">
                <p>{f.assignedSubjects?.join(", ") || "Unassigned"}</p>
                <p className="text-muted-foreground">
                  {f.studentCount} students • Groups: {f.assignedGroups?.join(", ") || "-"}
                </p>
              </div>
            ),
          },
          {
            key: "cred",
            header: "Credentials",
            render: (f: any) => (
              <StatusBadge
                label={f.credentialConfigured ? "Configured" : "Missing"}
                variant={f.credentialConfigured ? "success" : "warning"}
              />
            ),
          },
          {
            key: "status",
            header: "Status",
            render: (f: any) => (
              <StatusBadge
                label={f.accountStatus}
                variant={f.accountStatus === "ACTIVE" ? "success" : f.accountStatus === "SUSPENDED" ? "danger" : "neutral"}
                dot
              />
            ),
          },
          {
            key: "login",
            header: "Last Login",
            render: (f: any) => (
              <span className="text-xs text-muted-foreground">
                {f.lastLoginAt
                  ? new Date(f.lastLoginAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                  : "Never"}
              </span>
            ),
          },
          {
            key: "actions",
            header: "Actions",
            className: "text-right",
            render: (f: any) => (
              <div className="flex flex-wrap justify-end gap-1.5">
                {!f.credentialConfigured ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="orange"
                    className="h-8 text-xs"
                    onClick={() => setReauthAction({ type: "create", faculty: f })}
                  >
                    Create Credentials
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => setReauthAction({ type: "reset", faculty: f })}
                    >
                      Temp Password
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs"
                      onClick={() => revokeMutation.mutate(f.id)}
                    >
                      Revoke
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={f.accountStatus === "ACTIVE" ? "destructive" : "secondary"}
                      className="h-8 text-xs"
                      onClick={() =>
                        setReauthAction({
                          type: f.accountStatus === "ACTIVE" ? "suspend" : "activate",
                          faculty: f,
                        })
                      }
                    >
                      {f.accountStatus === "ACTIVE" ? "Suspend" : "Activate"}
                    </Button>
                  </>
                )}
              </div>
            ),
          },
        ]}
        data={facultyList}
        rowKey={(f: any) => f.id}
        emptyTitle="No faculty records found"
      />

      {reauthAction && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-[20px] border border-border bg-card p-6 space-y-4 shadow-lg">
            <h2 className="text-base font-bold">Administrator Reauthentication</h2>
            <p className="text-xs text-muted-foreground">
              Enter your HOD/Admin password to{" "}
              {reauthAction.type === "create"
                ? "create login credentials"
                : reauthAction.type === "reset"
                ? "generate a temporary password"
                : reauthAction.type === "suspend"
                ? "suspend account"
                : "activate account"}{" "}
              for <span className="font-semibold text-foreground">{reauthAction.faculty.fullName}</span>.
            </p>
            <input
              type="password"
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder="Enter administrator password"
              className="flex h-11 w-full rounded-xl border border-input bg-background px-3.5 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setReauthAction(null);
                  setAdminPassword("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="orange"
                disabled={!adminPassword || actionMutation.isPending}
                onClick={() => actionMutation.mutate()}
              >
                {actionMutation.isPending ? "Authorizing..." : "Confirm"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function HodAuditLogsPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hod-audit-logs"],
    queryFn: async () => {
      const res = await api.get("/admin/audit-logs");
      return res.data?.data?.logs || res.data?.data || [];
    },
  });

  if (isLoading) return <TableSkeleton rows={8} cols={4} />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const logs = Array.isArray(data) ? data : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Security & Audit Logs</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Immutable trail of authentication, session revocation, and administrative actions
        </p>
      </div>
      <DataTable
        columns={[
          { key: "action", header: "Action", render: (l: any) => <StatusBadge label={l.action} variant="info" /> },
          { key: "resource", header: "Resource", render: (l: any) => l.resource },
          { key: "actor", header: "Actor", render: (l: any) => l.actor?.fullName || l.actorId || "System" },
          {
            key: "time",
            header: "Timestamp (IST)",
            render: (l: any) => new Date(l.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
          },
        ]}
        data={logs}
        rowKey={(l: any) => l.id}
        emptyTitle="No audit logs recorded"
      />
    </div>
  );
}
