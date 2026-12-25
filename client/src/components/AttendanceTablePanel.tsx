import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Download, FileSpreadsheet, Loader2, RefreshCw, Search } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

interface AttendanceTablePanelProps {
  endpoint: "/admin/attendance" | "/faculty/attendance";
  canEdit?: boolean;
}

function statusBadge(status: string) {
  if (status === "PRESENT") return <Badge variant="success">PRESENT</Badge>;
  if (status === "ABSENT") return <Badge variant="destructive">ABSENT</Badge>;
  if (status === "LATE") return <Badge variant="secondary">LATE</Badge>;
  if (status === "EXCUSED") return <Badge variant="outline">EXCUSED</Badge>;
  return <Badge variant="outline">Not Recorded</Badge>;
}

export function AttendanceTablePanel({ endpoint, canEdit = false }: AttendanceTablePanelProps) {
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>({
    totalRows: 0,
    present: 0,
    absent: 0,
    late: 0,
    excused: 0,
    notRecorded: 0,
    notScheduled: 0,
  });
  const [filters, setFilters] = useState<any>({ subjects: [], sections: [], groups: [] });
  const [pagination, setPagination] = useState({ page: 1, limit: 50, total: 0, totalPages: 1 });

  const [search, setSearch] = useState("");
  const [subjectCode, setSubjectCode] = useState("ALL");
  const [section, setSection] = useState("ALL");
  const [group, setGroup] = useState("ALL");
  const [status, setStatus] = useState("ALL");
  const [page, setPage] = useState(1);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"csv" | "xlsx" | null>(null);

  const buildParams = useCallback(() => {
    const p: Record<string, any> = { page, limit: 50 };
    if (search.trim()) p.search = search.trim();
    if (subjectCode !== "ALL") p.subjectCode = subjectCode;
    if (section !== "ALL") p.section = section;
    if (group !== "ALL") p.group = group;
    if (status !== "ALL") p.status = status;
    return p;
  }, [page, search, subjectCode, section, group, status]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(endpoint, { params: buildParams() });
      const d = res.data?.data;
      setRows(d?.rows || []);
      if (d?.summary) setSummary(d.summary);
      if (d?.filters) setFilters(d.filters);
      if (d?.pagination) setPagination(d.pagination);
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to load attendance");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [endpoint, buildParams]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 150);
    return () => window.clearTimeout(t);
  }, [load]);

  async function handleMark(row: any, nextStatus: "PRESENT" | "ABSENT" | "LATE" | "EXCUSED") {
    if (!row.labScheduleId) {
      toast.error("No lab session scheduled for this subject yet.");
      return;
    }
    setSavingId(row.id);
    try {
      await api.post("/faculty/attendance/mark", {
        registrationNumber: row.registrationNumber,
        subjectCode: row.subjectCode,
        labScheduleId: row.labScheduleId,
        status: nextStatus,
      });
      toast.success(`Marked ${row.registrationNumber} as ${nextStatus}`);
      await load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || "Failed to update attendance");
    } finally {
      setSavingId(null);
    }
  }

  async function handleExport(format: "csv" | "xlsx") {
    setExporting(format);
    try {
      const res = await api.get("/faculty/attendance/export", {
        params: { ...buildParams(), format },
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement("a");
      a.href = url;
      a.download = `RGMCSE_Attendance_Report.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${format.toUpperCase()} attendance report`);
    } catch {
      toast.error("Failed to export attendance");
    } finally {
      setExporting(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
        {[
          { label: "Total Records", val: summary.totalRows, color: "#2D493B" },
          { label: "Present", val: summary.present, color: "#15803D" },
          { label: "Absent", val: summary.absent, color: "#DC2626" },
          { label: "Late", val: summary.late, color: "#D97706" },
          { label: "Not Recorded", val: summary.notRecorded, color: "#5C6862" },
          { label: "Not Scheduled", val: summary.notScheduled, color: "#FF7F50" },
        ].map((c) => (
          <div
            key={c.label}
            className="rounded-xl border border-border bg-card p-3.5"
            style={{ borderTop: `3px solid ${c.color}` }}
          >
            <p className="text-[13px] font-medium text-muted-foreground">{c.label}</p>
            <p className="text-[28px] font-bold font-['Quicksand'] text-[#2D493B] dark:text-[#F0F3EF] mt-0.5">
              {c.val}
            </p>
          </div>
        ))}
      </div>

      {/* Filters & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-64">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search Reg. No or student..."
              className="pl-9 h-10 text-[15px]"
            />
          </div>
          <select value={subjectCode} onChange={(e) => { setSubjectCode(e.target.value); setPage(1); }} className="h-10 rounded-md border border-input bg-background px-2.5 text-[15px]">
            <option value="ALL">All Subjects</option>
            {(filters.subjects || []).map((s: string) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select value={section} onChange={(e) => { setSection(e.target.value); setPage(1); }} className="h-10 rounded-md border border-input bg-background px-2.5 text-[15px]">
            <option value="ALL">All Sections</option>
            {(filters.sections || []).map((s: string) => <option key={s} value={s}>Sec {s}</option>)}
          </select>
          <select value={group} onChange={(e) => { setGroup(e.target.value); setPage(1); }} className="h-10 rounded-md border border-input bg-background px-2.5 text-[15px]">
            <option value="ALL">All Groups</option>
            {(filters.groups || []).map((g: string) => <option key={g} value={g}>Group {g}</option>)}
          </select>
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="h-10 rounded-md border border-input bg-background px-2.5 text-[15px]">
            <option value="ALL">All Statuses</option>
            <option value="PRESENT">Present</option>
            <option value="ABSENT">Absent</option>
            <option value="LATE">Late</option>
            <option value="EXCUSED">Excused</option>
            <option value="NOT_RECORDED">Not Recorded</option>
          </select>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={exporting !== null} onClick={() => void handleExport("csv")}>
            {exporting === "csv" ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Download className="h-4 w-4 mr-1" />}
            CSV
          </Button>
          <Button size="sm" variant="outline" disabled={exporting !== null} onClick={() => void handleExport("xlsx")}>
            {exporting === "xlsx" ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <FileSpreadsheet className="h-4 w-4 mr-1" />}
            Excel
          </Button>
          <Button size="sm" variant="outline" onClick={() => void load()}>
            <RefreshCw className="h-4 w-4 mr-1" /> Refresh
          </Button>
        </div>
      </div>

      {/* Authoritative 11-column Table */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin text-[#2D493B]" />
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-border bg-card py-16 text-center text-[15px] text-muted-foreground">
          No allocated students match the selected filters.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>S.No.</TableHead>
                <TableHead>Registration Number</TableHead>
                <TableHead>Student Name</TableHead>
                <TableHead>Subject</TableHead>
                <TableHead>Section</TableHead>
                <TableHead>Group</TableHead>
                <TableHead>Assigned Faculty</TableHead>
                <TableHead>Lab Session</TableHead>
                <TableHead>Session Date</TableHead>
                <TableHead>Attendance Status</TableHead>
                <TableHead className="text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{r.sNo}</TableCell>
                  <TableCell className="font-mono text-[14px] font-semibold">{r.registrationNumber}</TableCell>
                  <TableCell className="font-semibold text-[#2D493B] dark:text-[#F0F3EF]">{r.studentName}</TableCell>
                  <TableCell><Badge variant="outline">{r.subjectCode}</Badge></TableCell>
                  <TableCell>{r.section}</TableCell>
                  <TableCell>{r.group}</TableCell>
                  <TableCell>{r.assignedFaculty}</TableCell>
                  <TableCell>{r.labSessionTitle}</TableCell>
                  <TableCell className="whitespace-nowrap">{r.sessionDateIst}</TableCell>
                  <TableCell>{statusBadge(r.status)}</TableCell>
                  <TableCell className="text-right whitespace-nowrap">
                    {canEdit && r.canEdit ? (
                      <div className="flex justify-end gap-1">
                        <Button
                          size="sm"
                          disabled={savingId === r.id}
                          className="h-8 px-2 bg-[#15803D] hover:bg-[#166534] text-white"
                          onClick={() => void handleMark(r, "PRESENT")}
                        >
                          P
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={savingId === r.id}
                          className="h-8 px-2"
                          onClick={() => void handleMark(r, "ABSENT")}
                        >
                          A
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={savingId === r.id}
                          className="h-8 px-2"
                          onClick={() => void handleMark(r, "LATE")}
                        >
                          L
                        </Button>
                      </div>
                    ) : (
                      <span className="text-[13px] text-muted-foreground">
                        {r.labSessionTitle === "Not Scheduled" ? "Not Scheduled" : "View Only"}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Pagination */}
      <div className="flex items-center justify-between text-[15px] text-muted-foreground">
        <span>
          Page {pagination.page} of {pagination.totalPages} ({pagination.total} students)
        </span>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" disabled={pagination.page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Previous
          </Button>
          <Button size="sm" variant="outline" disabled={pagination.page >= pagination.totalPages} onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}>
            Next
          </Button>
        </div>
      </div>
    </div>
  );
}
