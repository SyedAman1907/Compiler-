import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  ChevronRight,
  Download,
  Printer,
  Users,
  UserCog,
  ChevronsUpDown,
  Loader2,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { StatusBadge } from "@/components/ui/status-badge";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { ErrorState, EmptyState } from "@/components/feedback/States";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type ViewMode = "faculty" | "student" | "section";

export function HodAllocationsWorkspace() {
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<ViewMode>("faculty");
  const [search, setSearch] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [group, setGroup] = useState("");
  const [section, setSection] = useState("");
  const [page, setPage] = useState(1);

  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [drawerFaculty, setDrawerFaculty] = useState<any | null>(null);
  const [drawerPage, setDrawerPage] = useState(1);
  const [drawerSearch, setDrawerSearch] = useState("");
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconciling, setReconciling] = useState(false);
  const [reconcileData, setReconcileData] = useState<any | null>(null);

  const handleReconcile = async () => {
    setReconcileOpen(true);
    setReconciling(true);
    try {
      const res = await api.get("/portal/hod/allocations/reconcile");
      setReconcileData(res.data?.data || res.data);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to reconcile allocations");
    } finally {
      setReconciling(false);
    }
  };

  const [manageOpen, setManageOpen] = useState(false);
  const [manageRegNo, setManageRegNo] = useState("");
  const [manageSubject, setManageSubject] = useState<"ML" | "CNS">("ML");
  const [manageFacultyId, setManageFacultyId] = useState("");
  const [manageSection, setManageSection] = useState("A1");
  const [manageGroup, setManageGroup] = useState<"A" | "B">("A");
  const [savingManage, setSavingManage] = useState(false);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetPreview, setResetPreview] = useState<any | null>(null);
  const [resetPreviewLoading, setResetPreviewLoading] = useState(false);
  const [resetPassword, setResetPassword] = useState("");
  const [resetConfirmText, setResetConfirmText] = useState("");
  const [resetting, setResetting] = useState(false);

  async function openResetModal() {
    setResetOpen(true);
    setResetPassword("");
    setResetConfirmText("");
    setResetPreviewLoading(true);
    try {
      const res = await api.get("/portal/hod/allocations/reset-preview");
      setResetPreview(res.data?.data || null);
    } catch {
      toast.error("Failed to load reset preview");
    } finally {
      setResetPreviewLoading(false);
    }
  }

  async function handleExecuteReset() {
    setResetting(true);
    try {
      const res = await api.post("/portal/hod/allocations/reset", {
        password: resetPassword,
        confirmation: resetConfirmText,
      });
      const d = res.data?.data;
      toast.success(
        `Reset complete: cleared ${d?.clearedAllocations ?? 0} allocation(s), cancelled ${d?.cancelledFutureSchedules ?? 0} future session(s).`
      );
      setResetOpen(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-faculty-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-student-wise"] }),
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-faculty-students"] }),
        queryClient.invalidateQueries({ queryKey: ["consolidated-mapping-overview"] }),
        queryClient.invalidateQueries({ queryKey: ["faculty-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["faculty-students"] }),
        queryClient.invalidateQueries({ queryKey: ["student-dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["placement-leaderboard"] }),
      ]);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Allocation reset failed");
    } finally {
      setResetting(false);
    }
  }

  const summaryQuery = useQuery({
    queryKey: ["hod-allocations-faculty-summary", search, subjectCode, group, section],
    queryFn: async () => {
      const p = new URLSearchParams();
      if (search.trim()) p.set("search", search.trim());
      if (subjectCode) p.set("subjectCode", subjectCode);
      if (group) p.set("group", group);
      if (section) p.set("section", section);
      const res = await api.get(`/portal/hod/allocations/faculty-summary?${p.toString()}`);
      return res.data.data;
    },
  });

  const studentWiseQuery = useQuery({
    queryKey: ["hod-allocations-student-wise", page, search, group, section],
    enabled: viewMode === "student" || viewMode === "section",
    queryFn: async () => {
      const p = new URLSearchParams({ page: String(page), limit: "25" });
      if (search.trim()) p.set("search", search.trim());
      if (group) p.set("group", group);
      if (section) p.set("section", section);
      const res = await api.get(`/portal/hod/allocations/student-wise?${p.toString()}`);
      return res.data.data;
    },
  });

  const drawerQuery = useQuery({
    queryKey: [
      "hod-allocations-faculty-students",
      drawerFaculty?.facultyId,
      drawerFaculty?.subjectCode,
      drawerFaculty?.group,
      drawerPage,
      drawerSearch,
      section,
    ],
    enabled: Boolean(drawerFaculty),
    queryFn: async () => {
      const p = new URLSearchParams({
        facultyId: drawerFaculty.facultyId,
        subjectCode: drawerFaculty.subjectCode,
        group: drawerFaculty.group,
        page: String(drawerPage),
        limit: "25",
      });
      if (drawerSearch.trim()) p.set("search", drawerSearch.trim());
      if (section) p.set("section", section);
      const res = await api.get(`/portal/hod/allocations/faculty-students?${p.toString()}`);
      return res.data.data;
    },
  });

  if (summaryQuery.isError) {
    return <ErrorState onRetry={() => summaryQuery.refetch()} />;
  }

  const summary = summaryQuery.data?.summary;
  const laboratories: any[] = summaryQuery.data?.laboratories || [];
  const facultyOptions: any[] = summaryQuery.data?.facultyOptions || [];

  function toggleExpandAll(expand: boolean) {
    const next: Record<string, boolean> = {};
    for (const lab of laboratories) {
      for (const grp of ["A", "B"]) {
        for (const fac of lab.groups?.[grp] || []) {
          next[`${lab.subjectCode}:${grp}:${fac.facultyId}`] = expand;
        }
      }
    }
    setExpandedKeys(next);
  }

  function exportFacultyWiseCsv() {
    const rows = [
      ["Laboratory", "Code", "Group", "Faculty Name", "Employee ID", "Sections", "Assigned Students", "Status"].join(","),
    ];
    for (const lab of laboratories) {
      for (const grp of ["A", "B"]) {
        for (const fac of lab.groups?.[grp] || []) {
          rows.push(
            [
              `"${lab.subjectName}"`,
              lab.subjectCode,
              grp,
              `"${fac.facultyName}"`,
              fac.employeeId,
              `"${(fac.assignedSections || []).join(" ")}"`,
              fac.assignedStudentCount,
              fac.status,
            ].join(",")
          );
        }
      }
    }
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "rgmcse-faculty-wise-allocations.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  async function exportLabWiseExcel() {
    try {
      const res = await api.get("/portal/reports/export?type=allocations&format=xlsx", {
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = "rgmcse-laboratory-allocations.xlsx";
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to export Excel allocation report");
    }
  }

  async function handleSaveAllocation() {
    if (!manageRegNo.trim() || !manageFacultyId) {
      toast.error("Registration number and faculty are required");
      return;
    }
    setSavingManage(true);
    try {
      await api.post("/portal/hod/allocations/manage", {
        registrationNumber: manageRegNo.trim().toUpperCase(),
        subjectCode: manageSubject,
        facultyId: manageFacultyId,
        section: manageSection,
        group: manageGroup,
      });
      toast.success("Subject-specific allocation updated and logged");
      setManageOpen(false);
      setManageRegNo("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-faculty-summary"] }),
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-student-wise"] }),
        queryClient.invalidateQueries({ queryKey: ["hod-allocations-faculty-students"] }),
        queryClient.invalidateQueries({ queryKey: ["placement-leaderboard"] }),
        queryClient.invalidateQueries({ queryKey: ["student-public-details"] }),
      ]);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to update allocation");
    } finally {
      setSavingManage(false);
    }
  }

  const studentColumns: Column<any>[] = [
    {
      key: "reg",
      header: "Reg Number",
      render: (s) => <span className="font-mono text-xs font-semibold">{s.registrationNumber}</span>,
    },
    { key: "name", header: "Student Name", render: (s) => s.fullName },
    { key: "acadSec", header: "Academic Sec", render: (s) => s.academicSection || s.section || "—" },
    { key: "mlSec", header: "ML Sec", render: (s) => <span className="font-mono text-xs">{s.mlSection || "Not Allocated"}</span> },
    { key: "ml", header: "ML Faculty", render: (s) => <span className="text-xs font-medium">{s.mlFaculty}</span> },
    { key: "cnsSec", header: "CNS Sec", render: (s) => <span className="font-mono text-xs">{s.cnsSection || "Not Allocated"}</span> },
    { key: "cns", header: "CNS Faculty", render: (s) => <span className="text-xs font-medium">{s.cnsFaculty}</span> },
    {
      key: "act",
      header: "Action",
      render: (s) => (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setManageRegNo(s.registrationNumber);
            setManageSubject("CNS");
            setManageSection(s.cnsSection || s.section || "A1");
            setManageGroup(((s.cnsGroup || s.group) as "A" | "B") || "A");
            setManageFacultyId(s.cnsFacultyId || facultyOptions[0]?.id || "");
            setManageOpen(true);
          }}
        >
          <UserCog className="h-3.5 w-3.5 mr-1" /> Reassign
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight">Official Laboratory Allocations</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Faculty-wise hierarchical mapping across Machine Learning (ML) &amp; Cryptography and Network Security (CNS)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => void handleReconcile()}
          >
            {reconciling ? <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> : <Users className="h-3.5 w-3.5 mr-1.5" />}
            Reconcile Mappings
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setManageFacultyId(facultyOptions[0]?.id || "");
              setManageOpen(true);
            }}
          >
            <UserCog className="h-3.5 w-3.5 mr-1.5" /> Assign / Reassign Student
          </Button>
          <Button size="sm" variant="outline" onClick={exportFacultyWiseCsv}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export Faculty CSV
          </Button>
          <Button size="sm" variant="outline" onClick={() => void exportLabWiseExcel()}>
            <Download className="h-3.5 w-3.5 mr-1.5" /> Export Lab XLSX
          </Button>
          <Button size="sm" variant="outline" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5 mr-1.5" /> Print
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-red-700 border-red-200 hover:bg-red-50"
            onClick={() => void openResetModal()}
          >
            Reset Lab Allocations
          </Button>
        </div>
      </div>

      {/* Dynamic Summary Cards (Unique students strictly separated from subject allocations!) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
        {[
          { label: "Total Official Students", value: summary?.totalUniqueStudents ?? "—" },
          { label: "ML Allocated", value: summary?.mlAllocatedStudents ?? 0 },
          { label: "ML Unallocated", value: summary?.mlUnallocatedStudents ?? "—" },
          { label: "CNS Allocated", value: summary?.cnsAllocatedStudents ?? 0 },
          { label: "CNS Unallocated", value: summary?.cnsUnallocatedStudents ?? "—" },
          { label: "Fully Allocated", value: summary?.fullyAllocatedStudents ?? 0 },
          { label: "Unallocated Students", value: summary?.unassignedStudents ?? "—" },
          { label: "Conflicts", value: summary?.allocationConflicts ?? 0 },
        ].map((card) => (
          <div key={card.label} className="rounded-md border border-border bg-card p-3">
            <p className="text-[11px] text-muted-foreground truncate">{card.label}</p>
            <p className="text-lg font-bold mt-0.5">{card.value}</p>
          </div>
        ))}
      </div>

      {/* Controls & View Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <SearchField
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder={viewMode === "faculty" ? "Search faculty or ID..." : "Search reg no or student..."}
            className="w-64"
          />
          <select
            value={subjectCode}
            onChange={(e) => setSubjectCode(e.target.value)}
            aria-label="Filter by laboratory"
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All Laboratories</option>
            <option value="ML">Machine Learning Lab (ML)</option>
            <option value="CNS">CNS Lab (CNS)</option>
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
          <select
            value={section}
            onChange={(e) => {
              setSection(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by section"
            className="h-10 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All Sections</option>
            {["A", "B", "C", "D", "E", "F"].map((sec) => (
              <option key={sec} value={sec}>
                Section {sec}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-md border border-border p-0.5 bg-muted/30">
            {(
              [
                { id: "faculty", label: "Faculty-wise" },
                { id: "student", label: "Student-wise" },
                { id: "section", label: "Section-wise" },
              ] as const
            ).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setViewMode(v.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded ${
                  viewMode === v.id ? "bg-background shadow-sm text-foreground" : "text-muted-foreground"
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
          {viewMode === "faculty" && (
            <>
              <Button size="sm" variant="outline" onClick={() => toggleExpandAll(true)}>
                <ChevronsUpDown className="h-3.5 w-3.5 mr-1" /> Expand All
              </Button>
              <Button size="sm" variant="outline" onClick={() => toggleExpandAll(false)}>
                Collapse All
              </Button>
            </>
          )}
        </div>
      </div>

      {/* Faculty-wise Hierarchical View */}
      {viewMode === "faculty" ? (
        summaryQuery.isLoading ? (
          <div className="py-16 flex justify-center">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : laboratories.length === 0 ? (
          <EmptyState
            title="No laboratory allocations yet"
            description="All ML and CNS faculty currently have 0 allocated students. Mappings appear here dynamically as each faculty uploads and confirms their student list."
          />
        ) : (
          <div className="space-y-6">
            {laboratories.map((lab) => (
              <div key={lab.subjectCode} className="rounded-lg border border-border bg-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-border bg-muted/30 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <StatusBadge label={lab.subjectCode} variant="accent" />
                    <h2 className="text-sm font-semibold">{lab.subjectName}</h2>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Groups A &amp; B
                  </span>
                </div>

                <div className="divide-y divide-border">
                  {["A", "B"]
                    .filter((g) => !group || group === g)
                    .map((grp) => {
                      const facList: any[] = lab.groups?.[grp] || [];
                      const groupTotal = facList.reduce((acc, f) => acc + (f.assignedStudentCount || 0), 0);
                      return (
                        <div key={`${lab.subjectCode}-${grp}`} className="p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                              Group {grp} — {facList.length} Faculty • {groupTotal} Students
                            </h3>
                          </div>

                          {facList.length === 0 ? (
                            <p className="text-xs text-muted-foreground">No faculty mapped in Group {grp}.</p>
                          ) : (
                            <div className="overflow-x-auto rounded border border-border">
                              <table className="w-full text-sm">
                                <thead className="bg-muted/40 text-xs text-muted-foreground">
                                  <tr>
                                    <th className="px-3 py-2 text-left">Faculty Name</th>
                                    <th className="px-3 py-2 text-left">Faculty ID</th>
                                    <th className="px-3 py-2 text-left">Assigned Sections</th>
                                    <th className="px-3 py-2 text-right">Students</th>
                                    <th className="px-3 py-2 text-left">Status</th>
                                    <th className="px-3 py-2 text-right">Actions</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-border">
                                  {facList.map((fac) => {
                                    const rowKey = `${lab.subjectCode}:${grp}:${fac.facultyId}`;
                                    const isExpanded = Boolean(expandedKeys[rowKey]);
                                    return (
                                      <tr key={rowKey} className="hover:bg-muted/20">
                                        <td className="px-3 py-2.5 font-medium">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setExpandedKeys((prev) => ({ ...prev, [rowKey]: !prev[rowKey] }));
                                              setDrawerFaculty(fac);
                                              setDrawerPage(1);
                                            }}
                                            className="inline-flex items-center gap-1.5 text-left hover:text-accent"
                                          >
                                            {isExpanded ? (
                                              <ChevronDown className="h-3.5 w-3.5" />
                                            ) : (
                                              <ChevronRight className="h-3.5 w-3.5" />
                                            )}
                                            {fac.facultyName}
                                          </button>
                                        </td>
                                        <td className="px-3 py-2.5 font-mono text-xs">{fac.employeeId}</td>
                                        <td className="px-3 py-2.5 text-xs">
                                          {(fac.assignedSections || []).length > 0
                                            ? fac.assignedSections.join(", ")
                                            : "—"}
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-semibold">
                                          {fac.assignedStudentCount}
                                        </td>
                                        <td className="px-3 py-2.5">
                                          <StatusBadge label={fac.status} variant="success" />
                                        </td>
                                        <td className="px-3 py-2.5 text-right space-x-1.5">
                                          <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => {
                                              setDrawerFaculty(fac);
                                              setDrawerPage(1);
                                              setDrawerSearch("");
                                            }}
                                          >
                                            <Users className="h-3.5 w-3.5 mr-1" /> View Students
                                          </Button>
                                          <Button
                                            size="sm"
                                            variant="outline"
                                            onClick={() => {
                                              setManageSubject(fac.subjectCode as "ML" | "CNS");
                                              setManageGroup(fac.group as "A" | "B");
                                              setManageFacultyId(fac.facultyId);
                                              setManageOpen(true);
                                            }}
                                          >
                                            Manage
                                          </Button>
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        /* Student-wise / Section-wise View (1 row per student) */
        <DataTable
          columns={studentColumns}
          data={studentWiseQuery.data?.students || []}
          rowKey={(s) => s.id}
          loading={studentWiseQuery.isLoading}
          page={studentWiseQuery.data?.page || 1}
          totalPages={studentWiseQuery.data?.totalPages || 1}
          totalItems={studentWiseQuery.data?.total}
          onPageChange={setPage}
        />
      )}

      {/* View Assigned Students Drawer / Modal */}
      <Dialog open={Boolean(drawerFaculty)} onOpenChange={(o) => !o && setDrawerFaculty(null)}>
        <DialogContent className="max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {drawerFaculty?.facultyName} — {drawerFaculty?.subjectName} (Group {drawerFaculty?.group})
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <SearchField
              value={drawerSearch}
              onChange={(v) => {
                setDrawerSearch(v);
                setDrawerPage(1);
              }}
              placeholder="Search student registration number or name..."
              className="w-full sm:w-72"
            />
            <div className="overflow-x-auto rounded border border-border">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-2 text-left">S.No</th>
                    <th className="px-2.5 py-2 text-left">Reg No</th>
                    <th className="px-2.5 py-2 text-left">Student Name</th>
                    <th className="px-2.5 py-2 text-left">Year/Sem</th>
                    <th className="px-2.5 py-2 text-left">Section</th>
                    <th className="px-2.5 py-2 text-left">Group</th>
                    <th className="px-2.5 py-2 text-left">Lab</th>
                    <th className="px-2.5 py-2 text-left">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {drawerQuery.isLoading ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center">
                        <Loader2 className="h-5 w-5 animate-spin inline" />
                      </td>
                    </tr>
                  ) : (drawerQuery.data?.students || []).length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-muted-foreground">
                        No students found.
                      </td>
                    </tr>
                  ) : (
                    (drawerQuery.data?.students || []).map((st: any) => (
                      <tr key={st.allocationId}>
                        <td className="px-2.5 py-2">{st.serialNo}</td>
                        <td className="px-2.5 py-2 font-mono font-semibold">{st.registrationNumber}</td>
                        <td className="px-2.5 py-2">{st.fullName}</td>
                        <td className="px-2.5 py-2">
                          {st.year}/{st.semester}
                        </td>
                        <td className="px-2.5 py-2">{st.section}</td>
                        <td className="px-2.5 py-2">Group {st.group}</td>
                        <td className="px-2.5 py-2">{st.subjectCode}</td>
                        <td className="px-2.5 py-2">
                          <StatusBadge label={st.status} variant="success" />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {drawerQuery.data && drawerQuery.data.totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Page {drawerQuery.data.page} of {drawerQuery.data.totalPages} ({drawerQuery.data.total} students)
                </span>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={drawerPage <= 1}
                    onClick={() => setDrawerPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={drawerPage >= drawerQuery.data.totalPages}
                    onClick={() => setDrawerPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Assign / Reassign Allocation Modal */}
      <Dialog open={manageOpen} onOpenChange={setManageOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Assign / Reassign Student Allocation</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Student Registration Number</Label>
              <Input
                value={manageRegNo}
                onChange={(e) => setManageRegNo(e.target.value)}
                placeholder="e.g. 24091A0514"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <Label>Laboratory</Label>
                <select
                  value={manageSubject}
                  onChange={(e) => setManageSubject(e.target.value as "ML" | "CNS")}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                >
                  <option value="ML">ML Lab</option>
                  <option value="CNS">CNS Lab</option>
                </select>
              </div>
              <div>
                <Label>Lab Section</Label>
                <select
                  value={manageSection}
                  onChange={(e) => setManageSection(e.target.value)}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                >
                  {["A1", "A2", "A3", "A4", "A5", "A6"].map((sec) => (
                    <option key={sec} value={sec}>{sec}</option>
                  ))}
                </select>
              </div>
              <div>
                <Label>Group</Label>
                <select
                  value={manageGroup}
                  onChange={(e) => setManageGroup(e.target.value as "A" | "B")}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                >
                  <option value="A">Group A</option>
                  <option value="B">Group B</option>
                </select>
              </div>
            </div>
            <div>
              <Label>Assigned Faculty</Label>
              <select
                value={manageFacultyId}
                onChange={(e) => setManageFacultyId(e.target.value)}
                className="w-full rounded-md border bg-background px-3 py-2 text-sm"
              >
                {facultyOptions.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.employeeId})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setManageOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSaveAllocation()} disabled={savingManage}>
              {savingManage && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save Allocation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={resetOpen} onOpenChange={setResetOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-red-700">Reset All Laboratory Allocations</DialogTitle>
          </DialogHeader>
          {resetPreviewLoading ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <div className="space-y-3 text-xs">
              <p className="text-muted-foreground">
                A recoverable backup snapshot is stored inside <code>AuditLog</code> before clearing. Official student/faculty accounts, submissions, marks, attendance, and completed sessions are preserved.
              </p>
              {resetPreview && (
                <div className="grid grid-cols-2 gap-2 rounded border p-3 bg-muted/20">
                  <div><span className="text-muted-foreground">Active Allocations to Archive:</span> <strong>{resetPreview.willClear.activeAllocations}</strong></div>
                  <div><span className="text-muted-foreground">Future Sessions to Cancel:</span> <strong>{resetPreview.willClear.futureScheduledSessions}</strong></div>
                  <div><span className="text-muted-foreground">Students Preserved:</span> <strong>{resetPreview.willPreserve.studentMaster}</strong></div>
                  <div><span className="text-muted-foreground">Submissions Preserved:</span> <strong>{resetPreview.willPreserve.submissions}</strong></div>
                </div>
              )}
              <div>
                <Label>Administrator Password</Label>
                <Input
                  type="password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Enter HOD password"
                />
              </div>
              <div>
                <Label>Type <code>RESET LAB ALLOCATIONS</code> to confirm</Label>
                <Input
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  placeholder="RESET LAB ALLOCATIONS"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setResetOpen(false)}>Cancel</Button>
            <Button
              variant="destructive"
              disabled={resetting || !resetPassword || resetConfirmText !== "RESET LAB ALLOCATIONS"}
              onClick={() => void handleExecuteReset()}
            >
              {resetting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Confirm Reset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={reconcileOpen} onOpenChange={setReconcileOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Academic Mapping Reconciliation</DialogTitle>
          </DialogHeader>
          {reconciling ? (
            <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Auditing student, faculty, and group allocations...
            </div>
          ) : reconcileData ? (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "Total Students", value: reconcileData.counts?.totalStudents ?? 0 },
                  { label: "Total Faculty", value: reconcileData.counts?.totalFaculty ?? 0 },
                  { label: "Active Allocations", value: reconcileData.counts?.totalActiveAllocations ?? 0 },
                  { label: "Unassigned Students", value: reconcileData.counts?.unassignedStudentsCount ?? 0 },
                  { label: "Duplicate Mappings", value: reconcileData.counts?.duplicateAssignmentsCount ?? 0 },
                  { label: "Faculty w/o Students", value: reconcileData.counts?.facultyWithoutStudentsCount ?? 0 },
                  { label: "Group Mismatches", value: reconcileData.counts?.groupMismatchesCount ?? 0 },
                  { label: "Placeholder Faculty", value: reconcileData.counts?.placeholderFacultyCount ?? 0 },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-lg border p-2.5 bg-muted/30">
                    <div className="text-[11px] text-muted-foreground">{stat.label}</div>
                    <div className="text-lg font-bold">{stat.value}</div>
                  </div>
                ))}
              </div>
              {reconcileData.unassignedStudents?.length > 0 && (
                <div className="rounded-lg border p-3 space-y-1">
                  <div className="font-semibold text-xs text-amber-600">Unassigned Students ({reconcileData.unassignedStudents.length})</div>
                  <div className="max-h-28 overflow-y-auto text-xs text-muted-foreground space-y-0.5">
                    {reconcileData.unassignedStudents.slice(0, 20).map((s: any) => (
                      <div key={s.id || s.rollNumber}>{s.rollNumber} — {s.name} ({s.section})</div>
                    ))}
                  </div>
                </div>
              )}
              {reconcileData.duplicateAssignments?.length > 0 && (
                <div className="rounded-lg border p-3 space-y-1">
                  <div className="font-semibold text-xs text-rose-600">Duplicate Assignments ({reconcileData.duplicateAssignments.length})</div>
                  <div className="max-h-28 overflow-y-auto text-xs text-muted-foreground space-y-0.5">
                    {reconcileData.duplicateAssignments.slice(0, 20).map((d: any, i: number) => (
                      <div key={i}>{d.rollNumber || d.studentId} — {d.subjectCode} ({d.count}x)</div>
                    ))}
                  </div>
                </div>
              )}
              {reconcileData.groupMismatches?.length > 0 && (
                <div className="rounded-lg border p-3 space-y-1">
                  <div className="font-semibold text-xs text-amber-600">Group Mismatches ({reconcileData.groupMismatches.length})</div>
                  <div className="max-h-28 overflow-y-auto text-xs text-muted-foreground space-y-0.5">
                    {reconcileData.groupMismatches.slice(0, 20).map((g: any, i: number) => (
                      <div key={i}>{g.rollNumber} — {g.subjectCode} (Student: {g.studentGroup}, Alloc: {g.allocationGroup})</div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="py-6 text-center text-sm text-muted-foreground">No reconciliation data loaded.</div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setReconcileOpen(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
