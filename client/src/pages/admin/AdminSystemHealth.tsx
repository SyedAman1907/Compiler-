import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, Cpu, Database, HardDrive, RefreshCw, ShieldCheck, Server } from "lucide-react";
import { api } from "@/services/api";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

function val(v: unknown, suffix = ""): string {
  if (v === null || v === undefined || v === "") return "Unavailable";
  return `${v}${suffix}`;
}

export function AdminSystemHealth() {
  const [autoRefresh, setAutoRefresh] = useState(true);

  const { data, isLoading, isFetching, refetch, isError } = useQuery({
    queryKey: ["hod-system-health"],
    queryFn: async () => (await api.get("/portal/hod/system-health")).data?.data,
    refetchInterval: autoRefresh ? 15_000 : false,
  });

  const m = data?.metrics;
  const db = data?.database;
  const cache = data?.cache;
  const queue = data?.queue;
  const compiler = data?.compiler;

  const uptimeStr = (() => {
    const s = m?.uptimeSeconds;
    if (typeof s !== "number") return "Unavailable";
    const h = Math.floor(s / 3600);
    const min = Math.floor((s % 3600) / 60);
    return `${h}h ${min}m ${s % 60}s`;
  })();

  return (
    <PageShell
      title="System Health & Observability"
      subtitle="Live infrastructure telemetry, queue capacity, latency percentiles, and backup status"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <Badge variant={data?.status === "healthy" ? "success" : "destructive"}>
            {data?.status ? data.status.toUpperCase() : isLoading ? "CHECKING" : "ERROR"}
          </Badge>
          <span className="font-mono text-muted-foreground">
            Commit: {data?.deployedCommit ? String(data.deployedCommit).slice(0, 12) : "Unavailable"}
          </span>
          <span className="text-muted-foreground">• Uptime: {uptimeStr}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setAutoRefresh((v) => !v)}
          >
            Auto-refresh: {autoRefresh ? "ON (15s)" : "OFF"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>
      </div>

      {isError ? (
        <div className="rounded-lg border border-red-300 bg-red-50/70 p-4 text-sm text-red-800">
          Failed to fetch live system health metrics. Ensure your HOD session is active.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2 text-[#2D493B] dark:text-[#F3EADB]">
                <Activity className="h-4 w-4 text-[#FF7F50]" /> API Latency &amp; Traffic
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              <div className="flex justify-between"><span>Requests / min</span><strong>{val(m?.requestsPerMinute)}</strong></div>
              <div className="flex justify-between"><span>Error rate (5xx)</span><strong>{val(m?.errorRatePct, "%")}</strong></div>
              <div className="flex justify-between"><span>P50 Latency</span><strong>{val(m?.latency?.p50Ms, " ms")}</strong></div>
              <div className="flex justify-between"><span>P95 Latency</span><strong>{val(m?.latency?.p95Ms, " ms")}</strong></div>
              <div className="flex justify-between"><span>P99 Latency</span><strong>{val(m?.latency?.p99Ms, " ms")}</strong></div>
              <div className="flex justify-between"><span>Active Auth Sessions</span><strong>{val(data?.activeAuthenticatedSessions)}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2 text-[#2D493B] dark:text-[#F3EADB]">
                <Database className="h-4 w-4 text-[#FF7F50]" /> PostgreSQL &amp; Pool
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              <div className="flex justify-between">
                <span>Status</span>
                <Badge variant={db?.status === "connected" ? "success" : "destructive"}>{db?.status || "Unavailable"}</Badge>
              </div>
              <div className="flex justify-between"><span>Ping Latency</span><strong>{val(db?.latencyMs, " ms")}</strong></div>
              <div className="flex justify-between"><span>Pool Limit / Replica</span><strong>{val(db?.connectionLimitPerReplica)}</strong></div>
              <div className="flex justify-between"><span>Statement Timeout</span><strong>{val(db?.statementTimeoutMs, " ms")}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2 text-[#2D493B] dark:text-[#F3EADB]">
                <HardDrive className="h-4 w-4 text-[#FF7F50]" /> Redis Cache &amp; Queue
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              <div className="flex justify-between"><span>Redis Status</span><strong>{val(cache?.redisStatus)}</strong></div>
              <div className="flex justify-between"><span>L1 Cache Entries</span><strong>{cache ? `${cache.l1Entries}/${cache.maxL1Entries}` : "Unavailable"}</strong></div>
              <div className="flex justify-between"><span>In-flight Coalesced</span><strong>{val(cache?.inflightKeys)}</strong></div>
              <div className="flex justify-between"><span>BullMQ Queue Status</span><strong>{val(queue?.status)}</strong></div>
              <div className="flex justify-between"><span>Queued / Active / Failed</span><strong>{queue?.waiting !== null && queue?.waiting !== undefined ? `${queue.waiting} / ${queue.active} / ${queue.failed}` : "Unavailable"}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2 text-[#2D493B] dark:text-[#F3EADB]">
                <Server className="h-4 w-4 text-[#FF7F50]" /> Compiler Infrastructure
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              <div className="flex justify-between"><span>Provider</span><strong className="uppercase">{val(compiler?.provider)}</strong></div>
              <div className="flex justify-between"><span>E2B API Configured</span><strong>{compiler ? (compiler.e2bConfigured ? "Yes" : "No") : "Unavailable"}</strong></div>
              <div className="flex justify-between"><span>Worker Concurrency</span><strong>{val(compiler?.workerConcurrency)}</strong></div>
              <div className="flex justify-between"><span>Max Concurrent Sandboxes</span><strong>{val(compiler?.maxConcurrentSandboxes)}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2 text-[#2D493B] dark:text-[#F3EADB]">
                <Cpu className="h-4 w-4 text-[#FF7F50]" /> Process Resources
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              <div className="flex justify-between"><span>RSS Memory</span><strong>{val(m?.memory?.rssMb, " MB")}</strong></div>
              <div className="flex justify-between"><span>Heap Used / Total</span><strong>{m?.memory ? `${m.memory.heapUsedMb} / ${m.memory.heapTotalMb} MB` : "Unavailable"}</strong></div>
              <div className="flex justify-between"><span>CPU Load Avg (1m/5m/15m)</span><strong>{Array.isArray(m?.cpuLoadAvg) ? m.cpuLoadAvg.join(" / ") : "Unavailable"}</strong></div>
              <div className="flex justify-between"><span>Node Runtime</span><strong>{val(m?.nodeVersion)}</strong></div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm flex items-center gap-2 text-[#2D493B] dark:text-[#F3EADB]">
                <ShieldCheck className="h-4 w-4 text-[#FF7F50]" /> Backups &amp; Recovery
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5">
              <div className="flex justify-between">
                <span>Last Recorded Backup</span>
                <strong>
                  {data?.lastSuccessfulBackup?.createdAt
                    ? new Date(data.lastSuccessfulBackup.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                    : "Unavailable"}
                </strong>
              </div>
              <div className="flex justify-between">
                <span>Backup Action</span>
                <span className="font-mono text-[10px]">{val(data?.lastSuccessfulBackup?.action)}</span>
              </div>
              <div className="flex justify-between"><span>Deployed Commit</span><span className="font-mono">{data?.deployedCommit ? String(data.deployedCommit).slice(0, 12) : "Unavailable"}</span></div>
            </CardContent>
          </Card>
        </div>
      )}
    </PageShell>
  );
}
