import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Activity,
  Download,
  Eye,
  FileSpreadsheet,
  FlaskConical,
  GraduationCap,
  KeyRound,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Upload,
  UserPlus,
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
import { HodAcademicIntelligencePanel } from "@/components/academic/AcademicIntelligencePanels";
import { StudentDetailsDrawer } from "@/components/StudentDetailsDrawer";
import { HodAllocationsWorkspace } from "./HodAllocationsWorkspace";
import { DashboardSkeleton, TableSkeleton } from "@/components/skeletons/Skeletons";
import { EmptyState, ErrorState } from "@/components/feedback/States";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
      <div className="rounded-xl border border-[#2D493B]/25 bg-[#2D493B] text-white shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
              RGMCET • Dept. of CSE • HOD Intelligence
            </p>
            <h1 className="text-xl font-bold tracking-tight text-white drop-shadow-sm">
              HOD Administration Portal
            </h1>
            <p className="text-xs text-emerald-50 mt-0.5 drop-shadow-sm">
              Institution-wide academic governance, credentials, and live laboratory oversight
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" size="sm" className="bg-white/95 text-[#063D32] hover:bg-white">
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

          <div className="grid grid-cols-2 gap-2 pt-2 text-xs">
            <div className="rounded border border-border bg-muted/20 p-2">
              <span className="block text-[10px] text-muted-foreground">Profile Pending</span>
              <strong>{counts.profilePending ?? Math.max(0, counts.totalStudents - counts.profileCompleted)}</strong>
            </div>
            <div className="rounded border border-border bg-muted/20 p-2">
              <span className="block text-[10px] text-muted-foreground">LeetCode Linked</span>
              <strong>{counts.leetcodeLinked ?? 0}</strong>
            </div>
            <div className="rounded border border-border bg-muted/20 p-2">
              <span className="block text-[10px] text-muted-foreground">Ownership Verified</span>
              <strong className="text-emerald-700 dark:text-emerald-400">{counts.leetcodeOwnershipVerified ?? 0}</strong>
            </div>
            <div className="rounded border border-border bg-muted/20 p-2">
              <span className="block text-[10px] text-muted-foreground">LeetCode Sync Failed</span>
              <strong className={(counts.leetcodeSyncFailed ?? 0) > 0 ? "text-red-600" : ""}>{counts.leetcodeSyncFailed ?? 0}</strong>
            </div>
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

      <HodAcademicIntelligencePanel />
    </div>
  );
}

export function HodStudentsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [languageFilter, setLanguageFilter] = useState("");
  const [facultyFilter, setFacultyFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dobFilter, setDobFilter] = useState("");
  const [page, setPage] = useState(1);
  const [selectedStudentReg, setSelectedStudentReg] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    type: "toggle" | "revoke";
    student: any;
  } | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [newStu, setNewStu] = useState({
    registrationNumber: "",
    fullName: "",
    dateOfBirth: "",
    academicYear: "2026-2027",
    year: 3,
    semester: 2,
    department: "CSE",
    subjectCode: "ML",
    facultyId: "",
    section: "A1",
    group: "A",
    email: "",
    mobileNumber: "",
  });

  const { data: facultyListData } = useQuery({
    queryKey: ["hod-faculty-credentials-for-add"],
    queryFn: async () => {
      const res = await api.get("/portal/hod/faculty-credentials");
      return res.data?.data || [];
    },
    enabled: addModalOpen,
  });

  const createStudentMutation = useMutation({
    mutationFn: async () => {
      const res = await api.post("/portal/allocations/confirm", {
        registrationNumbers: [],
        newStudents: [
          {
            registrationNumber: newStu.registrationNumber.trim().toUpperCase(),
            fullName: newStu.fullName.trim(),
            dateOfBirth: newStu.dateOfBirth.trim(),
            email: newStu.email.trim() || undefined,
            mobileNumber: newStu.mobileNumber.trim() || undefined,
          },
        ],
        academicYear: newStu.academicYear,
        year: newStu.year,
        semester: newStu.semester,
        subjectCode: newStu.subjectCode,
        section: newStu.section,
        group: newStu.group,
        facultyId: newStu.facultyId || undefined,
      });
      return res.data?.data;
    },
    onSuccess: () => {
      toast.success("Student created and allocated successfully");
      setAddModalOpen(false);
      setNewStu((prev) => ({ ...prev, registrationNumber: "", fullName: "", dateOfBirth: "", email: "", mobileNumber: "" }));
      queryClient.invalidateQueries({ queryKey: ["hod-students"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to add student"),
  });

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hod-students", page, search, group, sectionFilter, subjectFilter, facultyFilter, languageFilter, statusFilter, dobFilter],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "25");
      if (search.trim()) params.set("search", search.trim());
      if (group) params.set("group", group);
      if (sectionFilter) params.set("section", sectionFilter);
      if (subjectFilter) params.set("subject", subjectFilter);
      if (facultyFilter.trim()) params.set("faculty", facultyFilter.trim());
      if (languageFilter) params.set("language", languageFilter);
      if (statusFilter) params.set("isActive", statusFilter);
      if (dobFilter) params.set("dobConfigured", dobFilter);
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
      render: (s) => (
        <button
          type="button"
          onClick={() => setSelectedStudentReg(s.registrationNumber)}
          className="font-mono text-xs font-semibold text-[#2D493B] hover:text-[#C2410C] hover:underline"
        >
          {s.registrationNumber}
        </button>
      ),
    },
    {
      key: "name",
      header: "Student Name",
      render: (s) => (
        <button
          type="button"
          onClick={() => setSelectedStudentReg(s.registrationNumber)}
          className="text-left font-medium hover:text-[#C2410C] hover:underline"
        >
          {s.fullName}
        </button>
      ),
    },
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
            onClick={() => setSelectedStudentReg(s.registrationNumber)}
            title="View unified student profile"
          >
            <Eye className="h-3 w-3 mr-1" />
            Profile
          </Button>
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
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setAddModalOpen(true)}>
            <UserPlus className="h-3.5 w-3.5 mr-1.5" />
            Add Student
          </Button>
          <Button asChild variant="orange" size="sm">
            <Link to="/admin/credential-import">
              <Upload className="h-3.5 w-3.5 mr-1.5" />
              Import DOB Excel
            </Link>
          </Button>
        </div>
      </div>

      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-border bg-card p-5 space-y-3 shadow-lg text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold">Add Student &amp; Laboratory Allocation</h2>
              <Button variant="ghost" size="sm" onClick={() => setAddModalOpen(false)}>Close</Button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-medium">Registration Number *</label>
                <Input value={newStu.registrationNumber} onChange={(e) => setNewStu({ ...newStu, registrationNumber: e.target.value.toUpperCase() })} placeholder="24091A0514" />
              </div>
              <div>
                <label className="font-medium">Full Name *</label>
                <Input value={newStu.fullName} onChange={(e) => setNewStu({ ...newStu, fullName: e.target.value })} placeholder="Student Full Name" />
              </div>
              <div>
                <label className="font-medium">Date of Birth (DD/MM/YYYY) *</label>
                <Input value={newStu.dateOfBirth} onChange={(e) => setNewStu({ ...newStu, dateOfBirth: e.target.value })} placeholder="15/08/2005" />
              </div>
              <div>
                <label className="font-medium">Academic Year</label>
                <Input value={newStu.academicYear} onChange={(e) => setNewStu({ ...newStu, academicYear: e.target.value })} />
              </div>
              <div>
                <label className="font-medium">Year &amp; Semester</label>
                <select
                  value={`${newStu.year}-${newStu.semester}`}
                  onChange={(e) => {
                    const [y, s] = e.target.value.split("-").map(Number);
                    setNewStu({ ...newStu, year: y, semester: s });
                  }}
                  className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="3-2">III B.Tech — II Sem (3-2)</option>
                  <option value="2-2">II B.Tech — II Sem (2-2)</option>
                </select>
              </div>
              <div>
                <label className="font-medium">Department</label>
                <Input value={newStu.department} onChange={(e) => setNewStu({ ...newStu, department: e.target.value.toUpperCase() })} />
              </div>
              <div>
                <label className="font-medium">Laboratory Subject</label>
                <select
                  value={newStu.subjectCode}
                  onChange={(e) => setNewStu({ ...newStu, subjectCode: e.target.value })}
                  className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="ML">Machine Learning Lab (ML)</option>
                  <option value="CNS">Cryptography &amp; Network Security Lab (CNS)</option>
                </select>
              </div>
              <div>
                <label className="font-medium">Assigned Faculty</label>
                <select
                  value={newStu.facultyId}
                  onChange={(e) => setNewStu({ ...newStu, facultyId: e.target.value })}
                  className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="">-- Select Faculty --</option>
                  {(facultyListData || []).map((f: any) => (
                    <option key={f.id} value={f.id}>{f.fullName} ({f.employeeId})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-medium">Section</label>
                <select
                  value={newStu.section}
                  onChange={(e) => setNewStu({ ...newStu, section: e.target.value })}
                  className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                >
                  {["A1", "A2", "A3", "A4", "A5", "A6"].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-medium">Group</label>
                <select
                  value={newStu.group}
                  onChange={(e) => setNewStu({ ...newStu, group: e.target.value })}
                  className="w-full h-9 rounded-md border border-input bg-background px-2 text-xs"
                >
                  <option value="A">Group A</option>
                  <option value="B">Group B</option>
                </select>
              </div>
              <div>
                <label className="font-medium">Email (Optional)</label>
                <Input value={newStu.email} onChange={(e) => setNewStu({ ...newStu, email: e.target.value })} placeholder="student@rgmcet.edu.in" />
              </div>
              <div>
                <label className="font-medium">Mobile (Optional)</label>
                <Input value={newStu.mobileNumber} onChange={(e) => setNewStu({ ...newStu, mobileNumber: e.target.value })} placeholder="9876543210" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setAddModalOpen(false)}>Cancel</Button>
              <Button
                variant="orange"
                size="sm"
                disabled={createStudentMutation.isPending || !newStu.registrationNumber || !newStu.fullName || !newStu.dateOfBirth}
                onClick={() => createStudentMutation.mutate()}
              >
                Create &amp; Allocate
              </Button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2.5">
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search reg no, name, section, subject, faculty..."
          className="w-full sm:w-72"
        />
        <select
          value={sectionFilter}
          onChange={(e) => {
            setSectionFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by section"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Sections</option>
          {["A1", "A2", "A3", "A4", "A5", "A6"].map((sec) => (
            <option key={sec} value={sec}>{sec}</option>
          ))}
        </select>
        <select
          value={subjectFilter}
          onChange={(e) => {
            setSubjectFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by subject"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Subjects</option>
          <option value="ML">ML Lab</option>
          <option value="CNS">CNS Lab</option>
        </select>
        <select
          value={languageFilter}
          onChange={(e) => {
            setLanguageFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by programming language"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Languages</option>
          <option value="C">C</option>
          <option value="CPP">C++</option>
          <option value="JAVA">Java 21</option>
          <option value="PYTHON">Python 3</option>
          <option value="PYTHON_ML">Python ML</option>
          <option value="JAVASCRIPT">JavaScript</option>
        </select>
        <Input
          value={facultyFilter}
          onChange={(e) => {
            setFacultyFilter(e.target.value);
            setPage(1);
          }}
          placeholder="Filter faculty..."
          aria-label="Filter by faculty"
          className="h-10 w-40 text-sm"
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
          value={dobFilter}
          onChange={(e) => {
            setDobFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by DOB credentials"
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">All Credentials</option>
          <option value="false">Credentials Pending</option>
          <option value="true">Credentials Configured</option>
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

      <StudentDetailsDrawer
        identifier={selectedStudentReg}
        onClose={() => setSelectedStudentReg(null)}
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
  return <HodAllocationsWorkspace />;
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

  const [addOpen, setAddOpen] = useState(false);
  const [creatingFaculty, setCreatingFaculty] = useState(false);
  const [newFac, setNewFac] = useState({
    fullName: "",
    employeeId: "",
    email: "",
    password: "",
    confirmPassword: "",
    department: "CSE",
    designation: "Assistant Professor",
    academicYear: "2026-2027",
    yearSem: "3-2",
    subjectCodes: ["ML"],
    sections: ["A"],
    group: "ALL",
    status: "ACTIVE" as "ACTIVE" | "INACTIVE",
  });

  async function handleCreateFaculty(e: React.FormEvent) {
    e.preventDefault();
    if (!newFac.fullName.trim() || !newFac.email.trim() || !newFac.password) {
      toast.error("Full name, institutional email, and temporary password are required");
      return;
    }
    if (newFac.password !== newFac.confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    const [yr, sem] = newFac.yearSem.split("-").map(Number);
    const allocations: any[] = [];
    for (const sc of newFac.subjectCodes) {
      for (const sec of newFac.sections) {
        allocations.push({ subjectCode: sc, section: sec, group: newFac.group, year: yr || 3, semester: sem || 2 });
      }
    }
    setCreatingFaculty(true);
    try {
      const res = await api.post("/portal/hod/faculty", {
        fullName: newFac.fullName.trim(),
        employeeId: newFac.employeeId.trim() || undefined,
        email: newFac.email.trim(),
        password: newFac.password,
        confirmPassword: newFac.confirmPassword,
        department: newFac.department,
        designation: newFac.designation,
        academicYear: newFac.academicYear,
        year: yr || 3,
        semester: sem || 2,
        status: newFac.status,
        allocations,
      });
      toast.success(`Faculty created (${res.data?.data?.assignedStudentCount ?? 0} students allocated)`);
      setAddOpen(false);
      setNewFac({
        fullName: "",
        employeeId: "",
        email: "",
        password: "",
        confirmPassword: "",
        department: "CSE",
        designation: "Assistant Professor",
        academicYear: "2026-2027",
        yearSem: "3-2",
        subjectCodes: ["ML"],
        sections: ["A"],
        group: "ALL",
        status: "ACTIVE",
      });
      queryClient.invalidateQueries({ queryKey: ["hod-faculty-credentials"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to create faculty");
    } finally {
      setCreatingFaculty(false);
    }
  }

  function handleExportFacultyCsv(list: any[]) {
    const header = ["S.No", "Faculty Name", "Faculty ID", "Email", "Subjects", "Sections", "Groups", "Assigned Students", "Status"].join(",");
    const rows = list.map((f, idx) =>
      [
        idx + 1,
        `"${String(f.fullName || "").replace(/"/g, '""')}"`,
        f.employeeId,
        f.email || "",
        `"${(f.assignedSubjects || []).join("; ")}"`,
        `"${(f.assignedSections || []).join("; ")}"`,
        `"${(f.assignedGroups || []).join("; ")}"`,
        f.studentCount ?? 0,
        f.accountStatus,
      ].join(",")
    );
    const blob = new Blob(["\uFEFF" + [header, ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rgmcse-faculty-directory.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadFacultyTemplate() {
    const header = "Faculty Name,Faculty ID,Email,Designation,Department,Academic Year,Year,Semester,Subject,Section,Group";
    const sample = "Dr. Sample Faculty,FAC2026,sample.faculty@rgmcet.edu.in,Assistant Professor,CSE,2026-2027,3,2,ML,A,A";
    const blob = new Blob(["\uFEFF" + [header, sample].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rgmcse-faculty-import-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleBulkImportCsv(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      if (lines.length < 2) {
        toast.error("CSV file has no faculty rows");
        return;
      }
      const rows = lines.slice(1).map((line) => {
        const cols = line.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
        return {
          fullName: cols[0],
          employeeId: cols[1] || undefined,
          email: cols[2],
          designation: cols[3] || "Assistant Professor",
          department: cols[4] || "CSE",
          academicYear: cols[5] || "2026-2027",
          year: Number(cols[6]) || 3,
          semester: Number(cols[7]) || 2,
          subjectCode: cols[8] || undefined,
          section: cols[9] || undefined,
          group: cols[10] || "ALL",
        };
      });
      const res = await api.post("/portal/hod/faculty/bulk-import", { rows });
      const d = res.data?.data || {};
      toast.success(`Imported ${d.createdCount ?? 0} faculty (${d.skippedCount ?? 0} duplicates skipped, ${d.rejectedRows?.length ?? 0} rejected)`);
      queryClient.invalidateQueries({ queryKey: ["hod-faculty-credentials"] });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Bulk import failed");
    } finally {
      e.target.value = "";
    }
  }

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-accent" />
            Faculty Management &amp; Credentials
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Official faculty directory, laboratory allocations, and secure credential administration
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" onClick={handleDownloadFacultyTemplate}>
            <FileSpreadsheet className="h-3.5 w-3.5 mr-1.5" /> Template CSV
          </Button>
          <label className="inline-flex cursor-pointer items-center rounded-md border bg-background px-3 py-1.5 text-xs font-medium hover:bg-muted">
            <Upload className="h-3.5 w-3.5 mr-1.5" /> Bulk Import
            <input type="file" accept=".csv" onChange={handleBulkImportCsv} className="hidden" />
          </label>
          <Button type="button" size="sm" variant="outline" onClick={() => handleExportFacultyCsv(facultyList)}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export
          </Button>
          <Button type="button" size="sm" variant="orange" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1.5" /> Add Faculty
          </Button>
        </div>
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

      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
          <form
            onSubmit={handleCreateFaculty}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-border bg-card p-6 space-y-4 shadow-xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-border pb-2">
              <h2 className="text-base font-bold">Add New Faculty &amp; Initial Allocations</h2>
              <Button type="button" size="sm" variant="ghost" onClick={() => setAddOpen(false)}>Close</Button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium mb-1">Full Name *</label>
                <input
                  required
                  value={newFac.fullName}
                  onChange={(e) => setNewFac((f) => ({ ...f, fullName: e.target.value }))}
                  placeholder="Dr. A. Sharma"
                  className="w-full rounded-md border bg-background px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Faculty ID (auto if blank)</label>
                <input
                  value={newFac.employeeId}
                  onChange={(e) => setNewFac((f) => ({ ...f, employeeId: e.target.value.toUpperCase() }))}
                  placeholder="FAC1010"
                  className="w-full rounded-md border bg-background px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Institutional Email *</label>
                <input
                  required
                  type="email"
                  value={newFac.email}
                  onChange={(e) => setNewFac((f) => ({ ...f, email: e.target.value }))}
                  placeholder="faculty@rgmcet.edu.in"
                  className="w-full rounded-md border bg-background px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Designation</label>
                <input
                  value={newFac.designation}
                  onChange={(e) => setNewFac((f) => ({ ...f, designation: e.target.value }))}
                  className="w-full rounded-md border bg-background px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Temporary Password (min 8 chars) *</label>
                <input
                  required
                  type="password"
                  value={newFac.password}
                  onChange={(e) => setNewFac((f) => ({ ...f, password: e.target.value }))}
                  className="w-full rounded-md border bg-background px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Confirm Password *</label>
                <input
                  required
                  type="password"
                  value={newFac.confirmPassword}
                  onChange={(e) => setNewFac((f) => ({ ...f, confirmPassword: e.target.value }))}
                  className="w-full rounded-md border bg-background px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Academic Year</label>
                <input
                  value={newFac.academicYear}
                  onChange={(e) => setNewFac((f) => ({ ...f, academicYear: e.target.value }))}
                  className="w-full rounded-md border bg-background px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Year &amp; Semester</label>
                <select
                  value={newFac.yearSem}
                  onChange={(e) => setNewFac((f) => ({ ...f, yearSem: e.target.value }))}
                  className="w-full rounded-md border bg-background px-3 py-2"
                >
                  <option value="3-2">3-2 — III B.Tech, II Semester</option>
                  <option value="2-2">2-2 — II B.Tech, II Semester</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <div>
                <label className="block font-medium mb-1">Assigned Subjects</label>
                <div className="flex flex-wrap gap-2">
                  {["ML", "CNS"].map((sub) => (
                    <label key={sub} className="inline-flex items-center gap-1.5 rounded border px-2 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newFac.subjectCodes.includes(sub)}
                        onChange={(e) =>
                          setNewFac((f) => ({
                            ...f,
                            subjectCodes: e.target.checked
                              ? [...f.subjectCodes, sub]
                              : f.subjectCodes.filter((s) => s !== sub),
                          }))
                        }
                      />
                      <span>{sub}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Sections</label>
                <div className="flex flex-wrap gap-2">
                  {["A", "B", "C"].map((sec) => (
                    <label key={sec} className="inline-flex items-center gap-1.5 rounded border px-2 py-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newFac.sections.includes(sec)}
                        onChange={(e) =>
                          setNewFac((f) => ({
                            ...f,
                            sections: e.target.checked
                              ? [...f.sections, sec]
                              : f.sections.filter((s) => s !== sec),
                          }))
                        }
                      />
                      <span>{sec}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-medium mb-1">Group</label>
                <select
                  value={newFac.group}
                  onChange={(e) => setNewFac((f) => ({ ...f, group: e.target.value }))}
                  className="w-full rounded-md border bg-background px-3 py-2"
                >
                  <option value="ALL">All Groups (A &amp; B)</option>
                  <option value="A">Group A</option>
                  <option value="B">Group B</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-border">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button type="submit" variant="orange" disabled={creatingFaculty}>
                {creatingFaculty ? "Creating..." : "Create Faculty & Allocate"}
              </Button>
            </div>
          </form>
        </div>
      )}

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
