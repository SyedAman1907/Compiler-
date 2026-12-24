"use client";

import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PageShell } from "@/components/PageShell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Search, ChevronDown, ChevronRight, Swords, Download } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

function participantCountOf(battle: any): number {
  return (
    battle.participantCount ??
    battle?._count?.participants ??
    (Array.isArray(battle.participants) ? battle.participants.length : undefined) ??
    0
  );
}

export function AdminBattleManagementPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [battles, setBattles] = useState<any[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [violations, setViolations] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [modeFilter, setModeFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .get("/admin/battles")
      .then((res) => {
        if (cancelled) return;
        const payload = res.data?.data || {};
        const list = payload.battles || payload || [];
        setBattles(Array.isArray(list) ? list : []);
        setSummary(payload.summary || null);
        setViolations(Array.isArray(payload.violations) ? payload.violations : []);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err?.response?.data?.error || err?.response?.data?.message || "Failed to load battles");
      })
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = battles.filter((b) => {
    if (statusFilter !== "ALL" && b.status !== statusFilter) return false;
    if (modeFilter !== "ALL" && b.type !== modeFilter) return false;
    if (
      search &&
      !b.title?.toLowerCase().includes(search.toLowerCase()) &&
      !String(b.id || b.battleId || "").toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  async function handleExportCsv() {
    try {
      const res = await api.get("/admin/battles/export", { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = "rgmcse-battles-report.csv";
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      toast.error("Failed to export battle report");
    }
  }

  return (
    <PageShell title="Battle Management" subtitle="Monitor coding battles, participants and results">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <div className="flex flex-col items-center justify-center gap-3 py-20 text-muted-foreground text-sm">
          <p>{error}</p>
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-xl font-bold tracking-tight">Battle Management</h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {battles.length} battle{battles.length === 1 ? "" : "s"} recorded
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" onClick={handleExportCsv}>
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Export CSV
              </Button>
              <Button variant="orange" size="sm" onClick={() => navigate("/admin/battles/questions")}>
                <Swords className="h-3.5 w-3.5 mr-1.5" />
                Battle Question Bank
              </Button>
            </div>
          </div>

          {summary && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: "Total Battles", val: summary.total ?? battles.length },
                { label: "Active", val: summary.active ?? 0 },
                { label: "Waiting", val: summary.waiting ?? 0 },
                { label: "Completed", val: summary.completed ?? 0 },
                { label: "Cancelled", val: summary.cancelled ?? 0 },
                { label: "Violations", val: summary.violations ?? violations.length },
              ].map((s) => (
                <div key={s.label} className="rounded-lg border border-border bg-card p-3">
                  <p className="text-[11px] text-muted-foreground">{s.label}</p>
                  <p className="text-lg font-bold">{s.val}</p>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search battles..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-9 w-full rounded border border-input bg-background px-3 py-2 text-sm"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded border border-input bg-background px-2.5 py-2 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="WAITING">Waiting</option>
              <option value="STARTED">Active</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
            </select>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="rounded border border-input bg-background px-2.5 py-2 text-xs"
            >
              <option value="ALL">All Modes</option>
              <option value="DUEL_1V1">1v1</option>
              <option value="DUO_2V2">2v2</option>
              <option value="TRIO_3V3">3v3</option>
              <option value="SQUAD_4V4">4v4</option>
            </select>
          </div>

          <div className="rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8" />
                  <TableHead>Title</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Participants</TableHead>
                  <TableHead>Winner</TableHead>
                  <TableHead>Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center">
                      <p className="text-muted-foreground text-sm">No battles found.</p>
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((battle: any) => {
                    const id = battle.id || battle.battleId;
                    const open = expandedId === id;
                    const participants = Array.isArray(battle.participants) ? battle.participants : [];
                    return (
                      <TableRow key={id} className="align-top">
                        <TableCell>
                          <button
                            type="button"
                            aria-label={open ? "Collapse details" : "Expand details"}
                            onClick={() => setExpandedId(open ? null : id)}
                            className="rounded p-1 hover:bg-secondary"
                          >
                            {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                          </button>
                        </TableCell>
                        <TableCell className="font-medium">{battle.title}</TableCell>
                        <TableCell className="text-xs">
                          <Badge variant="outline">{battle.type || "DUEL_1V1"}</Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          <Badge
                            variant={
                              battle.status === "COMPLETED"
                                ? "success"
                                : battle.status === "STARTED"
                                ? "accent"
                                : "secondary"
                            }
                          >
                            {battle.status || "WAITING"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs">
                          {participantCountOf(battle)}
                          {battle.maxParticipants ? ` / ${battle.maxParticipants}` : ""}
                        </TableCell>
                        <TableCell className="text-xs">
                          {battle.winner?.fullName || battle.winnerName || "—"}
                        </TableCell>
                        <TableCell className="text-xs">
                          {battle.createdAt ? new Date(battle.createdAt).toLocaleDateString() : "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>

          {expandedId &&
            (() => {
              const battle = battles.find((b) => (b.id || b.battleId) === expandedId);
              if (!battle) return null;
              const participants = Array.isArray(battle.participants) ? battle.participants : [];
              return (
                <div className="rounded-xl border border-border p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold">{battle.title} — Participants</h3>
                    <div className="flex items-center gap-2">
                      {battle.invitationCode && (
                        <Badge variant="outline">Code: {battle.invitationCode}</Badge>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => navigate(`/admin/battles/${battle.id || battle.battleId}/details`)}
                      >
                        View Full Details
                      </Button>
                    </div>
                  </div>
                  {participants.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No participants have joined yet.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Name</TableHead>
                          <TableHead>Registration</TableHead>
                          <TableHead>Score</TableHead>
                          <TableHead>Solved</TableHead>
                          <TableHead>Penalty</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {participants.map((p: any) => (
                          <TableRow key={p.userId || p.id}>
                            <TableCell className="text-sm">
                              {p.user?.fullName || p.fullName || "Unknown"}
                            </TableCell>
                            <TableCell className="text-xs font-mono">
                              {p.user?.registrationNumber || "—"}
                            </TableCell>
                            <TableCell className="text-xs">{p.score ?? 0}</TableCell>
                            <TableCell className="text-xs">{p.problemsSolved ?? 0}</TableCell>
                            <TableCell className="text-xs">{p.totalPenalty ?? 0}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                  <p className="text-xs text-muted-foreground">
                    Questions allocated: {battle._count?.battleQuestions ?? battle.questionCount ?? 0}
                    {battle.endedAt ? ` • Ended ${new Date(battle.endedAt).toLocaleString()}` : ""}
                  </p>
                </div>
              );
            })()}
        </div>
      )}
    </PageShell>
  );
}
