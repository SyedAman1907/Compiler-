"use client";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, BarChart3, FileText, TrendingUp, Download } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function Reports() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin-reports"],
    queryFn: async () => {
      const res = await api.get("/admin/reports");
      return res.data.data || {};
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Reports</h2>
          <p className="text-sm text-muted-foreground">Platform analytics and reports.</p>
        </div>
      </div>
      <div className="grid md:grid-cols-3 gap-6 mb-8">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Submissions</CardTitle>
            <BarChart3 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data?.totalSubmissions || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Accepted</CardTitle>
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data?.acceptedSubmissions || 0}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Acceptance Rate</CardTitle>
            <FileText className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data?.acceptanceRate || 0}%</div>
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Academic Report Exports</CardTitle>
          <CardDescription>Download verified database-driven reports in CSV, Excel, or PDF format.</CardDescription>
        </CardHeader>
        <CardContent className="grid sm:grid-cols-3 gap-4">
          {[
            { label: "Marks Report (CSV)", type: "marks", format: "csv" },
            { label: "Attendance Report (CSV)", type: "attendance", format: "csv" },
            { label: "Lab Allocations (XLSX)", type: "allocations", format: "xlsx" },
          ].map((item) => (
            <Button
              key={item.type}
              variant="outline"
              className="justify-start"
              onClick={async () => {
                try {
                  const res = await api.get(`/portal/reports/export?type=${item.type}&format=${item.format}`, {
                    responseType: "blob",
                  });
                  const url = window.URL.createObjectURL(new Blob([res.data]));
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `${item.type}-report.${item.format}`;
                  a.click();
                  window.URL.revokeObjectURL(url);
                  toast.success(`${item.label} downloaded`);
                } catch (err: any) {
                  toast.error(err?.response?.data?.message || `Failed to export ${item.label}`);
                }
              }}
            >
              <Download className="h-4 w-4 mr-2" />
              {item.label}
            </Button>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
