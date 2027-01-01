"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { Users, FileCode, Monitor, FileText, Clock, Loader2 } from "lucide-react";
import { Code } from "lucide-react";

export function AdminDashboard() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const [yearFilter, setYearFilter] = useState<string>("ALL");

  useEffect(() => {
    setLoading(true);
    const qs = yearFilter !== "ALL" ? `?year=${yearFilter}` : "";
    api.get(`/portal/hod/dashboard${qs}`)
      .then((res) => setStats(res.data?.data?.counts || res.data?.data || {}))
      .catch(() => setStats({}))
      .finally(() => setLoading(false));
  }, [yearFilter]);

  return (
    <PageShell title="Admin Dashboard" subtitle="Institutional overview, year-wise cohort counts, and compiler management">
      <div className="flex flex-wrap items-center gap-1.5 mb-4">
        {[
          { v: "ALL", label: "All Years" },
          { v: "1", label: "First Year" },
          { v: "2", label: "Second Year" },
          { v: "3", label: "Third Year" },
          { v: "4", label: "Fourth Year" },
        ].map((item) => (
          <button
            key={item.v}
            type="button"
            onClick={() => setYearFilter(item.v)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
              yearFilter === item.v
                ? "border-[#2D493B] bg-[#2D493B] text-[#F3EADB]"
                : "border-border bg-card text-foreground hover:bg-secondary/60"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-semibold text-dark-espresso">Students</CardTitle>
            <Users className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-dark-espresso">{stats?.totalStudents || 0}</div>
            <p className="text-xs text-muted-foreground">Registered students</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-semibold text-dark-espresso">Lab Allocations</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-dark-espresso">{stats?.totalAllocations || 0}</div>
            <p className="text-xs text-muted-foreground">Student-subject allocations</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-semibold text-dark-espresso">Active Labs</CardTitle>
            <Monitor className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-dark-espresso">{stats?.activeLabs || 0}</div>
            <p className="text-xs text-muted-foreground">Live lab sessions</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-semibold text-dark-espresso">Compiler</CardTitle>
            <Code className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <Badge variant="success">Online</Badge>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">System Status</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              <div className="flex items-center justify-between py-2 border-b border-border">
                <span className="text-sm text-muted-foreground">E2B Interactive PTY Engine</span>
                <Badge variant="success">Operational</Badge>
              </div>
              <div className="flex items-center justify-between py-2 border-b border-border">
                <span className="text-sm text-muted-foreground">Supported Languages</span>
                <Badge variant="secondary">7</Badge>
              </div>
              <div className="flex items-center justify-between py-2">
                <span className="text-sm text-muted-foreground">Queued Executions</span>
                <span className="text-sm font-medium text-dark-espresso">{stats?.queueDepth || 0}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-4 w-4 animate-spin" />
              </div>
            ) : (
              <div className="text-center py-8 text-muted-foreground text-sm">
                Activity feed will appear here.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
