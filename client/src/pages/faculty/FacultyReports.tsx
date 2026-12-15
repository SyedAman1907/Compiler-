"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2, Activity, FileText } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function FacultyReports() {
  const [loading, setLoading] = useState(true);
  const [reports, setReports] = useState<any[]>([]);

  useEffect(() => {
    api.get("/faculty/reports")
      .then((res) => setReports(res.data.data || []))
      .catch(() => setReports([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Reports" subtitle="Generate and view academic reports">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Class Performance</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-4">
              <div>
                <div className="text-xs text-muted-foreground">Average Score</div>
                <div className="text-2xl font-bold">{loading ? "—" : "78.5"}</div>
              </div>
              <Activity className="h-8 w-8 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Submission Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-4">
              <div>
                <div className="text-xs text-muted-foreground">Submitted vs Assigned</div>
                <div className="text-2xl font-bold">{loading ? "—" : "92%"}</div>
              </div>
              <FileText className="h-8 w-8 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Completion Rate</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between py-4">
              <div>
                <div className="text-xs text-muted-foreground">Completed Programs</div>
                <div className="text-2xl font-bold">{loading ? "—" : "85%"}</div>
              </div>
              <Loader2 className="h-8 w-8 text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
