import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Cpu, Pause, Play, RefreshCw, Server, Terminal } from "lucide-react";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/status-badge";
import { ErrorState } from "@/components/feedback/States";
import { DashboardSkeleton } from "@/components/skeletons/Skeletons";

export function HodCompilerMonitoringPage() {
  const qc = useQueryClient();

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ["hod-compiler-monitoring"],
    queryFn: async () => (await api.get("/compiler/monitoring")).data.data,
    refetchInterval: 5000,
  });

  const toggleMutation = useMutation({
    mutationFn: async (pause: boolean) =>
      (await api.post(`/compiler/monitoring/${pause ? "pause" : "resume"}`)).data.data,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["hod-compiler-monitoring"] }),
  });

  if (isLoading) return <DashboardSkeleton />;
  if (isError || !data) {
    return <ErrorState title="Compiler monitoring unavailable" onRetry={() => refetch()} />;
  }

  const engine = data.engine || {};
  const queue = data.redisQueue || {};
  const host = data.host || {};
  const images: string[] = engine.availableImages || [];
  const langCounts: Record<string, number> = engine.languageCounts || {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Compiler Infrastructure Monitor</h1>
          <p className="text-xs text-muted-foreground">
            Provider: <strong>Docker</strong> · Active Tunnel:{" "}
            <strong>{data.activeTunnelProvider || data.connectionType || "Local Docker Engine"}</strong> · Environment:{" "}
            <strong>{data.environmentMode || "Development"}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          {engine.executionEnabled ? (
            <Button
              variant="destructive"
              size="sm"
              onClick={() => toggleMutation.mutate(true)}
              disabled={toggleMutation.isPending}
            >
              <Pause className="mr-1.5 h-3.5 w-3.5" />
              Pause Execution
            </Button>
          ) : (
            <Button
              size="sm"
              onClick={() => toggleMutation.mutate(false)}
              disabled={toggleMutation.isPending || !data.engineReachable}
            >
              <Play className="mr-1.5 h-3.5 w-3.5" />
              Resume Execution
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Docker Engine</span>
            <Server className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <StatusBadge
              variant={engine.dockerConnected ? "success" : "danger"}
              label={engine.dockerConnected ? `v${engine.dockerVersion || "Ready"}` : "Offline"}
            />
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Execution Switch</span>
            <Terminal className="h-4 w-4 text-muted-foreground" />
          </div>
          <div className="mt-2">
            <StatusBadge
              variant={engine.executionEnabled ? "success" : "warning"}
              label={engine.executionEnabled ? "Enabled" : "Paused / Disabled"}
            />
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Active Containers</span>
            <Cpu className="h-4 w-4 text-muted-foreground" />
          </div>
          <p className="mt-2 text-2xl font-semibold text-foreground">
            {engine.activeContainers ?? 0} / {engine.maxConcurrentContainers ?? 2}
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Redis Queue</span>
            <StatusBadge
              variant={queue.available ? "success" : "danger"}
              label={queue.available ? "Connected" : "Offline"}
            />
          </div>
          <p className="mt-2 text-sm text-foreground">
            Queued: <strong>{queue.waiting ?? 0}</strong> · Active: <strong>{queue.active ?? 0}</strong>
          </p>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <span className="text-xs text-muted-foreground">Cloudflare Tunnel</span>
          <div className="mt-2">
            <StatusBadge
              variant={data.cloudflareStatus === "Connected" ? "success" : "warning"}
              label={data.cloudflareStatus || "Inactive"}
            />
          </div>
        </Card>
        <Card className="p-4">
          <span className="text-xs text-muted-foreground">SSH Fallback (localhost.run)</span>
          <div className="mt-2">
            <StatusBadge
              variant={data.sshFallbackStatus === "Connected" ? "success" : "neutral"}
              label={data.sshFallbackStatus || "Standby"}
            />
          </div>
        </Card>
        <Card className="p-4">
          <span className="text-xs text-muted-foreground">Compiler Availability</span>
          <div className="mt-2">
            <StatusBadge
              variant={data.compilerAvailable ? "success" : "danger"}
              label={data.compilerAvailable ? "Available" : "Unavailable (503)"}
            />
          </div>
        </Card>
        <Card className="p-4">
          <span className="text-xs text-muted-foreground">Last Execution / Check</span>
          <p className="mt-2 text-xs text-foreground">
            Exec:{" "}
            <strong>
              {engine.lastSuccessfulExecutionAt
                ? new Date(engine.lastSuccessfulExecutionAt).toLocaleTimeString()
                : "None yet"}
            </strong>
          </p>
          <p className="text-[11px] text-muted-foreground">
            Check:{" "}
            {data.lastConnectivityCheckAt
              ? new Date(data.lastConnectivityCheckAt).toLocaleTimeString()
              : "—"}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Execution Metrics & Host Health</h2>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-border p-3">
              <span className="text-muted-foreground">Completed Executions</span>
              <p className="mt-1 text-lg font-semibold text-foreground">{engine.completedExecutions ?? 0}</p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <span className="text-muted-foreground">Failed Executions</span>
              <p className="mt-1 text-lg font-semibold text-foreground">{engine.failedExecutions ?? 0}</p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <span className="text-muted-foreground">Avg Execution Time</span>
              <p className="mt-1 text-lg font-semibold text-foreground">{engine.averageExecutionTimeMs ?? 0} ms</p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <span className="text-muted-foreground">Host Memory / Load</span>
              <p className="mt-1 text-lg font-semibold text-foreground">
                {host.memoryUsedPercent ?? 0}% · {host.loadAvg1m ?? 0}
              </p>
            </div>
          </div>
        </Card>

        <Card className="p-4 space-y-3">
          <h2 className="text-sm font-semibold text-foreground">Available Runtime Images ({images.length}/6)</h2>
          <div className="flex flex-wrap gap-2">
            {images.length === 0 ? (
              <p className="text-xs text-muted-foreground">No cynex-compiler-* images detected on Docker host.</p>
            ) : (
              images.map((img) => (
                <span
                  key={img}
                  className="rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs font-mono text-foreground"
                >
                  {img}
                </span>
              ))
            )}
          </div>
          <div className="pt-2 border-t border-border">
            <h3 className="text-xs font-medium text-muted-foreground mb-2">Language-wise Executions</h3>
            <div className="flex flex-wrap gap-3 text-xs">
              {Object.entries(langCounts).map(([lang, count]) => (
                <span key={lang} className="text-foreground">
                  {lang}: <strong>{count}</strong>
                </span>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
