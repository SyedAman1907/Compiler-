import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ClipboardList,
  Download,
  Eye,
  FileSpreadsheet,
  FlaskConical,
  MessageSquare,
  Plus,
  Users,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { DashboardSkeleton, TableSkeleton } from "@/components/skeletons/Skeletons";
import { EmptyState, ErrorState } from "@/components/feedback/States";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { StatusBadge } from "@/components/ui/status-badge";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FacultyAnalyticsPanel } from "@/components/academic/AcademicIntelligencePanels";
import { StudentDetailsDrawer } from "@/components/StudentDetailsDrawer";

export function FacultyDashboardPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["faculty-dashboard"],
    queryFn: async () => {
      const res = await api.get("/portal/faculty/dashboard");
      return res.data.data;
    },
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Could not load faculty dashboard"
        onRetry={() => refetch()}
      />
    );
  }

  const { faculty, assignedLabs, stats, schedules, recentSubmissions } = data;

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#2D493B]/25 bg-[#2D493B] text-white shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-200">
              RGMCET • Dept. of CSE • Faculty Portal
            </p>
            <h1 className="text-xl font-bold tracking-tight text-white drop-shadow-sm">
              Faculty Workspace — {faculty.fullName}
            </h1>
            <p className="text-xs text-emerald-50 mt-0.5 drop-shadow-sm">
              {faculty.employeeId} • {faculty.department} • {faculty.email}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="secondary" size="sm" className="bg-white/95 text-[#063D32] hover:bg-white">
              <Link to="/faculty/question-bank">Create / Publish Program</Link>
            </Button>
            <Button asChild variant="secondary" size="sm" className="bg-white/95 text-[#063D32] hover:bg-white">
              <Link to="/faculty/submissions">Review Submissions</Link>
            </Button>
            <Button asChild variant="secondary" size="sm" className="bg-white/95 text-[#063D32] hover:bg-white">
              <Link to="/faculty/reports">Download Reports</Link>
            </Button>
            <Button asChild variant="orange" size="sm">
              <Link to="/faculty/students">
                <Users className="h-3.5 w-3.5 mr-1.5" />
                My Students
              </Link>
            </Button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-md border border-border bg-card p-4 space-y-1">
          <p className="text-xs text-muted-foreground">Assigned Students</p>
          <p className="text-2xl font-bold">{stats.totalAssignedStudents}</p>
          <p className="text-xs text-muted-foreground">{stats.totalAllocations} lab allocations</p>
        </div>
        <div className="rounded-md border border-border bg-card p-4 space-y-1">
          <p className="text-xs text-muted-foreground">Active Lab Sessions</p>
          <p className="text-2xl font-bold">{stats.activeSessions}</p>
          <p className="text-xs text-muted-foreground">{stats.totalSessions} total scheduled</p>
        </div>
        <div className="rounded-md border border-border bg-card p-4 space-y-1">
          <p className="text-xs text-muted-foreground">Recent Submissions</p>
          <p className="text-2xl font-bold">{stats.recentSubmissionsCount}</p>
          <p className="text-xs text-muted-foreground">Scoped to your allocations</p>
        </div>
        <div className="rounded-md border border-border bg-card p-4 space-y-1">
          <p className="text-xs text-muted-foreground">Unanswered Discussions</p>
          <p className="text-2xl font-bold">{stats.unansweredQuestions}</p>
          <Link to="/discussions" className="text-xs text-accent hover:underline">
            Answer student doubts →
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-md border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-accent" />
            Assigned Laboratories & Groups
          </h2>
          {assignedLabs.length === 0 ? (
            <EmptyState
              title="No laboratory groups assigned"
              description="HOD can assign laboratory sections and groups to your faculty profile."
            />
          ) : (
            <div className="space-y-2">
              {assignedLabs.map((l: any, idx: number) => (
                <div
                  key={`${l.subjectCode}-${l.group}-${idx}`}
                  className="flex items-center justify-between rounded border border-border p-3 text-sm"
                >
                  <div>
                    <p className="font-semibold">{l.subjectName}</p>
                    <p className="text-xs text-muted-foreground">
                      {l.subjectCode} • Group {l.group}
                      {l.section ? ` • Section ${l.section}` : ""}
                    </p>
                  </div>
                  <StatusBadge label={`${l.count} Students`} variant="accent" />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-md border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-muted-foreground" />
            Recent Submissions
          </h2>
          {recentSubmissions.length === 0 ? (
            <EmptyState
              title="No submissions yet"
              description="Student lab submissions will appear here in real time."
            />
          ) : (
            <div className="space-y-2">
              {recentSubmissions.slice(0, 6).map((s: any) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded border border-border px-3 py-2 text-xs"
                >
                  <div>
                    <p className="font-medium">
                      {s.user?.registrationNumber} — {s.problem?.title || "Lab Program"}
                    </p>
                    <p className="text-muted-foreground">{s.language}</p>
                  </div>
                  <StatusBadge
                    label={s.status}
                    variant={s.status === "ACCEPTED" ? "success" : "neutral"}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {schedules.length > 0 && (
        <div className="rounded-md border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Scheduled Sessions</h2>
          <div className="space-y-2">
            {schedules.slice(0, 5).map((s: any) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded border border-border px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-semibold">{s.title}</p>
                  <p className="text-muted-foreground">
                    {s.subject?.name} • Section {s.section?.name} •{" "}
                    {new Date(s.scheduledStartAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                  </p>
                </div>
                <StatusBadge label={s.status} variant={s.status === "ACTIVE" ? "success" : "neutral"} dot />
              </div>
            ))}
          </div>
        </div>
      )}

      <FacultyAnalyticsPanel />
    </div>
  );
}

export function FacultyStudentsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [page, setPage] = useState(1);
  const [selectedStudentReg, setSelectedStudentReg] = useState<string | null>(null);
  const [editAlloc, setEditAlloc] = useState<any | null>(null);
  const [editSection, setEditSection] = useState("A1");
  const [editGroup, setEditGroup] = useState("A");
  const [savingEdit, setSavingEdit] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["faculty-students", page, search, group],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "25");
      if (search.trim()) params.set("search", search.trim());
      if (group) params.set("group", group);
      const res = await api.get(`/portal/faculty/students?${params.toString()}`);
      return res.data.data;
    },
  });

  async function handleExportCsv() {
    try {
      const res = await api.get("/portal/allocations/export", { responseType: "blob" });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = "my-allocated-students.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to export allocated students");
    }
  }

  async function handleSaveEdit() {
    if (!editAlloc) return;
    setSavingEdit(true);
    try {
      await api.patch(`/portal/allocations/${editAlloc.id}`, {
        section: editSection,
        group: editGroup,
      });
      toast.success("Mapping updated");
      setEditAlloc(null);
      await Promise.all([
        refetch(),
        queryClient.invalidateQueries({ queryKey: ["faculty-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-faculty-summary"] }),
      ]);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to update mapping");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleRemoveAlloc(alloc: any) {
    if (!window.confirm(`Remove ${alloc.student.registrationNumber} from ${alloc.subjectCode} (${alloc.section || "-"})?`)) {
      return;
    }
    try {
      await api.delete(`/portal/allocations/${alloc.id}`);
      toast.success("Student mapping removed");
      await Promise.all([
        refetch(),
        queryClient.invalidateQueries({ queryKey: ["faculty-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["faculty-authorized-options"] }),
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-faculty-summary"] }),
      ]);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to remove mapping");
    }
  }

  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const rows = data?.students || [];
  const totalCount = data?.total ?? 0;
  const columns: Column<any>[] = [
    {
      key: "reg",
      header: "Reg Number",
      render: (r) => (
        <button
          type="button"
          onClick={() => setSelectedStudentReg(r.student.registrationNumber)}
          className="font-mono text-xs font-semibold text-[#2D493B] hover:text-[#C2410C] hover:underline"
        >
          {r.student.registrationNumber}
        </button>
      ),
    },
    {
      key: "name",
      header: "Student Name",
      render: (r) => (
        <button
          type="button"
          onClick={() => setSelectedStudentReg(r.student.registrationNumber)}
          className="text-left font-medium hover:text-[#C2410C] hover:underline"
        >
          {r.student.fullName}
        </button>
      ),
    },
    {
      key: "lab",
      header: "Allocated Lab",
      render: (r) => (
        <span className="text-xs">
          <StatusBadge label={r.subjectCode} variant="accent" className="mr-1.5" />
          {r.subjectName}
        </span>
      ),
    },
    {
      key: "labSec",
      header: "Lab Section",
      render: (r) => <span className="font-mono text-xs font-semibold">{r.section || "—"}</span>,
    },
    { key: "group", header: "Group", render: (r) => `Group ${r.group}` },
    {
      key: "profile",
      header: "Profile",
      render: (r) => (
        <StatusBadge
          label={r.student.profileCompleted ? "Completed" : "Pending"}
          variant={r.student.profileCompleted ? "success" : "warning"}
        />
      ),
    },
    {
      key: "actions",
      header: "Actions",
      className: "text-right",
      render: (r) => (
        <div className="flex items-center justify-end gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => {
              setEditAlloc(r);
              setEditSection(r.section || "A1");
              setEditGroup(r.group || "A");
            }}
          >
            Edit
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs text-red-700 border-red-200 hover:bg-red-50"
            onClick={() => void handleRemoveAlloc(r)}
          >
            Remove
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8 text-xs"
            onClick={() => setSelectedStudentReg(r.student.registrationNumber)}
          >
            <Eye className="h-3 w-3 mr-1" /> Profile
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">My Allocated Students: {totalCount}</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Students officially mapped to your laboratory batches
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="orange">
            <Link to="/faculty/mapping">
              <Plus className="h-3.5 w-3.5 mr-1.5" /> Upload Student List
            </Link>
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleExportCsv()} disabled={totalCount === 0}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export CSV
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap gap-3">
        <SearchField
          value={search}
          onChange={(v) => {
            setSearch(v);
            setPage(1);
          }}
          placeholder="Search registration number or name..."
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
      </div>
      {!isLoading && totalCount === 0 && !search.trim() && !group ? (
        <div className="rounded-xl border border-dashed border-[#2D493B]/35 bg-[#FAF7F2] p-8 text-center space-y-3">
          <Users className="h-8 w-8 mx-auto text-[#2D493B]/70" />
          <p className="text-sm font-semibold text-[#2D493B]">
            No students allocated yet. Upload your student list to begin.
          </p>
          <Button asChild size="sm" variant="orange">
            <Link to="/faculty/mapping">Go to Student Mapping</Link>
          </Button>
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          rowKey={(r) => r.id}
          loading={isLoading}
          page={data?.page || 1}
          totalPages={data?.totalPages || 1}
          totalItems={data?.total}
          onPageChange={setPage}
        />
      )}
      {editAlloc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-border bg-card p-5 space-y-4 shadow-lg">
            <h2 className="text-sm font-bold">
              Edit Mapping — {editAlloc.student.registrationNumber} ({editAlloc.subjectCode})
            </h2>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <Label>Lab Section</Label>
                <select
                  value={editSection}
                  onChange={(e) => setEditSection(e.target.value)}
                  className="w-full mt-1 rounded-md border border-input bg-background px-2 py-2 text-xs"
                >
                  {["A1", "A2", "A3", "A4", "A5", "A6"].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Group</Label>
                <select
                  value={editGroup}
                  onChange={(e) => setEditGroup(e.target.value)}
                  className="w-full mt-1 rounded-md border border-input bg-background px-2 py-2 text-xs"
                >
                  <option value="A">Group A</option>
                  <option value="B">Group B</option>
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="outline" onClick={() => setEditAlloc(null)}>Cancel</Button>
              <Button size="sm" variant="orange" disabled={savingEdit} onClick={() => void handleSaveEdit()}>
                Save
              </Button>
            </div>
          </div>
        </div>
      )}
      <StudentDetailsDrawer
        identifier={selectedStudentReg}
        onClose={() => setSelectedStudentReg(null)}
      />
    </div>
  );
}

export function FacultyReportsPage() {
  const [downloading, setDownloading] = useState<string | null>(null);

  async function downloadReport(type: "allocations" | "community", format: "xlsx" | "pdf") {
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
      toast.error(err?.response?.data?.error || "Failed to generate report");
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5 text-accent" />
          Faculty Academic Reports
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Download verified PDF and Excel reports scoped to your assigned students
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-md border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Laboratory Allocations Report</h2>
          <p className="text-xs text-muted-foreground">
            Export all students assigned to your Machine Learning / CNS laboratory batches.
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="orange"
              size="sm"
              disabled={downloading !== null}
              onClick={() => downloadReport("allocations", "xlsx")}
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              {downloading === "allocations-xlsx" ? "Generating..." : "Excel (.xlsx)"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downloading !== null}
              onClick={() => downloadReport("allocations", "pdf")}
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              {downloading === "allocations-pdf" ? "Generating..." : "PDF (.pdf)"}
            </Button>
          </div>
        </div>

        <div className="rounded-md border border-border bg-card p-5 space-y-3">
          <h2 className="text-sm font-semibold">Community Analytics Report</h2>
          <p className="text-xs text-muted-foreground">
            Export student discussion contributions and verified community points leaderboard.
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              variant="orange"
              size="sm"
              disabled={downloading !== null}
              onClick={() => downloadReport("community", "xlsx")}
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              {downloading === "community-xlsx" ? "Generating..." : "Excel (.xlsx)"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={downloading !== null}
              onClick={() => downloadReport("community", "pdf")}
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              {downloading === "community-pdf" ? "Generating..." : "PDF (.pdf)"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function FacultySimpleModulePage({
  title,
  subtitle,
  endpoint,
  emptyTitle,
  emptyDescription,
}: {
  title: string;
  subtitle: string;
  endpoint: string;
  emptyTitle: string;
  emptyDescription: string;
}) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["faculty-module", endpoint],
    queryFn: async () => {
      const res = await api.get(endpoint);
      return res.data?.data;
    },
  });

  if (isLoading) return <TableSkeleton rows={5} cols={4} />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const items = Array.isArray(data)
    ? data
    : Array.isArray(data?.schedules)
    ? data.schedules
    : Array.isArray(data?.problems)
    ? data.problems
    : [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold tracking-tight">{title}</h1>
        <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>
      </div>
      {items.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="rounded-md border border-border bg-card divide-y divide-border">
          {items.map((item: any, idx: number) => (
            <div key={item.id || idx} className="p-4 flex items-center justify-between text-sm">
              <div>
                <p className="font-semibold">{item.title || item.name || item.subjectName || "Record"}</p>
                <p className="text-xs text-muted-foreground">
                  {item.description || item.status || item.difficulty || ""}
                </p>
              </div>
              {item.status && <StatusBadge label={item.status} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
