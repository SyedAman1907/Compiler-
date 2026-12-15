"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Activity } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminReports() {
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/reports")
      .then((res) => setReports(res.data.data || []))
      .catch(() => setReports([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Academic Reports" subtitle="Generate institutional reports">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Student Performance</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-4 border-t border-border">
              <span className="text-sm text-muted-foreground">Class Average</span>
              <div className="text-2xl font-bold">{loading ? "—" : "78.5"}</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Lab Completion</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-4 border-t border-border">
              <span className="text-sm text-muted-foreground">Completion Rate</span>
              <div className="text-2xl font-bold">{loading ? "—" : "85%"}</div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Compiler Usage</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-4 border-t border-border">
              <span className="text-sm text-muted-foreground">Executions Today</span>
              <div className="text-2xl font-bold">{loading ? "—" : "1,240"}</div>
            </div>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
