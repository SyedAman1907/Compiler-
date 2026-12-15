"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Code, Activity } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminCompilerManagement() {
  const [loading, setLoading] = useState(true);
  const [compilerStatus, setCompilerStatus] = useState<any>(null);
  const [languages, setLanguages] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>(null);

  useEffect(() => {
    Promise.all([
      api.get("/compiler/health"),
      api.get("/compiler/languages"),
      api.get("/compiler/queue/status"),
    ])
      .then(([healthRes, langRes, queueRes]) => {
        setCompilerStatus(healthRes.data.data);
        setLanguages(langRes.data.data || []);
        setMetrics(queueRes.data.data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Compiler Management" subtitle="Piston execution engine monitoring and language configuration">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Compiler Status</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-4">
              <span className="text-sm text-muted-foreground">Piston Engine</span>
              <Badge variant={loading || !compilerStatus?.online ? "destructive" : "success"}>
                {loading ? "Checking..." : compilerStatus.online ? "Online" : "Offline"}
              </Badge>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Total Executions</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{loading ? "—" : metrics?.totalExecutions || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Queue Depth</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{loading ? "—" : metrics?.queueDepth || 0}</div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Installed Languages</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : languages.length === 0 ? (
              <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
                No languages installed.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Language</TableHead>
                      <TableHead>Version</TableHead>
                      <TableHead className="w-1/4">Type</TableHead>
                      <TableHead className="w-1/4">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {languages.map((l: any) => (
                      <TableRow key={l.code}>
                        <TableCell className="font-medium">{l.name || l.code}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{l.version || "—"}</TableCell>
                        <TableCell>
                          <Badge variant="secondary">{l.compiled ? "Compiled" : "Interpreted"}</Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="success">Installed</Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Execution Metrics</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Successful Executions</span>
                  <span className="text-sm font-medium">{metrics?.successfulExecutions || 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Failed Executions</span>
                  <span className="text-sm font-medium text-destructive">{metrics?.failedExecutions || 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Pending Submissions</span>
                  <span className="text-sm font-medium">{metrics?.pendingSubmissions || 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Active Workers</span>
                  <span className="text-sm font-medium">{metrics?.activeWorkers || 0}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Avg Execution Time</span>
                  <span className="text-sm font-medium">{metrics?.averageExecutionTimeMs || 0} ms</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-sm text-muted-foreground">Timeout Count</span>
                  <span className="text-sm font-medium">{metrics?.timeoutCount || 0}</span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
