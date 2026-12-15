import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Download,
  Eye,
  FileArchive,
  FileText,
  RefreshCw,
} from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { SearchField } from "@/components/ui/search-field";
import { DataTable, type Column } from "@/components/tables/DataTable";
import { ErrorState } from "@/components/feedback/States";
import { DashboardSkeleton, TableSkeleton } from "@/components/skeletons/Skeletons";

async function fetchPdfBlobUrl(recordId: string, inline: boolean): Promise<{ url: string; filename: string }> {
  const res = await api.get(`/portal/lab-records/${recordId}/download?inline=${inline ? "1" : "0"}`, {
    responseType: "blob",
  });
  const cd = String(res.headers["content-disposition"] || "");
  const match = cd.match(/filename="([^"]+)"/);
  const filename = match?.[1] || `Lab_Record_${recordId}.pdf`;
  const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }));
  return { url, filename };
}

export function FacultyLabRecordsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["faculty-lab-records"],
    queryFn: async () => {
      const res = await api.get("/portal/faculty/lab-records");
      return res.data?.data || [];
    },
  });

  const approveMutation = useMutation({
    mutationFn: async (recordId: string) => {
      await api.post(`/portal/lab-records/${recordId}/approve`);
    },
    onSuccess: () => {
      toast.success("Laboratory record approved");
      queryClient.invalidateQueries({ queryKey: ["faculty-lab-records"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Approval failed"),
  });

  const regenMutation = useMutation({
    mutationFn: async (recordId: string) => {
      await api.post(`/portal/lab-records/${recordId}/retry`);
    },
    onSuccess: () => {
      toast.success("PDF regeneration queued");
      queryClient.invalidateQueries({ queryKey: ["faculty-lab-records"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Regeneration failed"),
  });

  const correctionsMutation = useMutation({
    mutationFn: async (recordId: string) => {
      await api.post(`/portal/lab-records/${recordId}/request-corrections`, {
        notes: "Please review and resubmit required experiments.",
      });
    },
    onSuccess: () => {
      toast.success("Corrections requested");
      queryClient.invalidateQueries({ queryKey: ["faculty-lab-records"] });
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Action failed"),
  });

  async function handleDownload(recordId: string, inline: boolean) {
    setBusyId(recordId);
    try {
      const { url, filename } = await fetchPdfBlobUrl(recordId, inline);
      if (inline) {
        window.open(url, "_blank", "noopener,noreferrer");
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "PDF not ready");
    } finally {
      setBusyId(null);
    }
  }

  async function handleBulkZip(rows: any[]) {
    const readyIds = rows.filter((r) => r.id && r.pdfStatus === "READY").map((r) => r.id);
    if (readyIds.length === 0) {
      toast.error("No ready laboratory record PDFs to download");
      return;
    }
    try {
      const res = await api.post("/portal/lab-records/bulk-zip", { recordIds: readyIds }, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "faculty-lab-records.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      toast.success(`Downloaded ${readyIds.length} records as ZIP`);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Bulk ZIP failed");
    }
  }

  if (isLoading) return <TableSkeleton rows={6} cols={6} />;
  if (isError) return <ErrorState onRetry={() => refetch()} />;

  const rows = (Array.isArray(data) ? data : []).filter((r: any) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      r.registrationNumber.toLowerCase().includes(q) ||
      r.studentName.toLowerCase().includes(q) ||
      r.subjectCode.toLowerCase().includes(q)
    );
  });

  const columns: Column<any>[] = [
    {
      key: "student",
      header: "Student",
      render: (r) => (
        <div>
          <p className="font-semibold">{r.studentName}</p>
          <p className="text-xs text-muted-foreground font-mono">
            {r.registrationNumber} • Grp {r.group}
          </p>
        </div>
      ),
    },
    {
      key: "lab",
      header: "Laboratory",
      render: (r) => (
        <span className="text-xs">
          <StatusBadge label={r.subjectCode} variant="accent" className="mr-1.5" />
          {r.subjectName}
        </span>
      ),
    },
    {
      key: "progress",
      header: "Completion",
      render: (r) => (
        <span className="text-xs font-medium">
          {r.completedPrograms}/{r.totalPrograms} ({r.completionPct}%)
        </span>
      ),
    },
    {
      key: "pdf",
      header: "PDF Status",
      render: (r) => (
        <StatusBadge
          label={r.pdfStatus}
          variant={r.pdfStatus === "READY" ? "success" : r.pdfStatus === "GENERATING" ? "info" : "neutral"}
        />
      ),
    },
    {
      key: "approval",
      header: "Approval",
      render: (r) => (
        <StatusBadge
          label={r.approvalStatus}
          variant={r.approvalStatus === "APPROVED" ? "success" : r.approvalStatus === "CORRECTIONS_REQUESTED" ? "warning" : "neutral"}
        />
      ),
    },
    {
      key: "actions",
      header: "Actions",
      className: "text-right",
      render: (r) =>
        r.id && r.pdfStatus === "READY" ? (
          <div className="flex flex-wrap justify-end gap-1">
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => handleDownload(r.id, true)} disabled={busyId === r.id}>
              <Eye className="h-3 w-3 mr-1" /> Preview
            </Button>
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => handleDownload(r.id, false)} disabled={busyId === r.id}>
              <Download className="h-3 w-3 mr-1" /> PDF
            </Button>
            {r.approvalStatus !== "APPROVED" && (
              <Button type="button" size="sm" variant="orange" className="h-8 text-xs" onClick={() => approveMutation.mutate(r.id)}>
                <CheckCircle2 className="h-3 w-3 mr-1" /> Approve
              </Button>
            )}
            <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => correctionsMutation.mutate(r.id)}>
              Corrections
            </Button>
            <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" onClick={() => regenMutation.mutate(r.id)}>
              <RefreshCw className="h-3 w-3" />
            </Button>
          </div>
        ) : (
          <span className="text-xs text-muted-foreground">Awaiting 100%</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <FileText className="h-5 w-5 text-accent" />
            Laboratory Records
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Automatically generated student laboratory record PDFs for your assigned batches
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => handleBulkZip(rows)}>
          <FileArchive className="h-3.5 w-3.5 mr-1.5" />
          Bulk Download ZIP
        </Button>
      </div>

      <SearchField value={search} onChange={setSearch} placeholder="Search registration no, student, or lab..." className="max-w-sm" />

      <DataTable columns={columns} data={rows} rowKey={(r) => r.labAllocationId} emptyTitle="No assigned students found" />
    </div>
  );
}

export function HodLabRecordsPage() {
  const [search, setSearch] = useState("");
  const [subjectCode, setSubjectCode] = useState("");
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hod-lab-records", page, search, subjectCode],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "25");
      if (search.trim()) params.set("search", search.trim());
      if (subjectCode) params.set("subjectCode", subjectCode);
      const res = await api.get(`/portal/hod/lab-records?${params.toString()}`);
      return res.data?.data;
    },
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !data) return <ErrorState onRetry={() => refetch()} />;

  const { stats, records } = data;

  async function handleBulkZip() {
    const ids = (records || []).filter((r: any) => r.pdfStatus === "READY").map((r: any) => r.id);
    if (ids.length === 0) {
      toast.error("No ready PDFs on this page");
      return;
    }
    try {
      const res = await api.post("/portal/lab-records/bulk-zip", { recordIds: ids }, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "application/zip" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "hod-lab-records.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Bulk ZIP failed");
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <FileText className="h-5 w-5 text-accent" />
            Institution Laboratory Records
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Centralized tracking of 100% completion, PDF generation, and faculty approvals
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={handleBulkZip}>
          <FileArchive className="h-3.5 w-3.5 mr-1.5" />
          Bulk ZIP
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total Official Students</p>
          <p className="text-2xl font-bold mt-1">{stats.totalStudents}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Completed Records</p>
          <p className="text-2xl font-bold mt-1">{stats.completedRecords}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Generated PDFs</p>
          <p className="text-2xl font-bold mt-1">{stats.readyPdfs}</p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Approved / Awaiting</p>
          <p className="text-2xl font-bold mt-1">
            {stats.approvedRecords} / {stats.pendingApproval}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-3">
        <SearchField value={search} onChange={(v) => { setSearch(v); setPage(1); }} placeholder="Search reg no or student..." className="w-full sm:w-72" />
        <select
          value={subjectCode}
          onChange={(e) => { setSubjectCode(e.target.value); setPage(1); }}
          aria-label="Filter by subject"
          className="h-11 rounded-xl border border-input bg-background px-3 text-sm"
        >
          <option value="">All Laboratories</option>
          <option value="ML">Machine Learning Lab (ML)</option>
          <option value="CNS">Cryptography & Network Security Lab (CNS)</option>
        </select>
      </div>

      <DataTable
        columns={[
          { key: "reg", header: "Reg No", render: (r: any) => <span className="font-mono text-xs font-semibold">{r.registrationNumber}</span> },
          { key: "name", header: "Student", render: (r: any) => r.studentName },
          { key: "lab", header: "Lab", render: (r: any) => <StatusBadge label={r.subjectCode} variant="accent" /> },
          { key: "pct", header: "Completion", render: (r: any) => `${r.completedPrograms}/${r.totalPrograms} (${r.completionPct}%)` },
          { key: "pdf", header: "PDF Status", render: (r: any) => <StatusBadge label={r.pdfStatus} variant={r.pdfStatus === "READY" ? "success" : "neutral"} /> },
          { key: "app", header: "Approval", render: (r: any) => <StatusBadge label={r.approvalStatus} variant={r.approvalStatus === "APPROVED" ? "success" : "neutral"} /> },
        ]}
        data={records || []}
        rowKey={(r: any) => r.id}
        page={data.page}
        totalPages={data.totalPages}
        totalItems={data.total}
        onPageChange={setPage}
        emptyTitle="No laboratory records generated yet"
        emptyDescription="Records appear automatically as students progress through assigned laboratory programs."
      />
    </div>
  );
}
