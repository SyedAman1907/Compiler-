"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminViolations() {
  const [loading, setLoading] = useState(true);
  const [violations, setViolations] = useState<any[]>([]);

  useEffect(() => {
    api.get("/admin/violations")
      .then((res) => setViolations(res.data.data || []))
      .catch(() => setViolations([]))
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Violation Reports" subtitle="Review and manage academic integrity violations">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : violations.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No violations recorded.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Student</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead className="w-1/5">Status</TableHead>
                <TableHead className="w-1/4">Date</TableHead>
                <TableHead className="w-1/4">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {violations.map((v) => (
                <TableRow key={v.id}>
                  <TableCell className="font-medium">{v.studentName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{v.type}</TableCell>
                  <TableCell>
                    <Badge variant={v.severity === "HIGH" ? "destructive" : v.severity === "MEDIUM" ? "secondary" : "outline"}>
                      {v.severity}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Badge variant={v.reviewStatus === "CONFIRMED" ? "success" : "secondary"}>
                      {v.reviewStatus}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">{v.timestamp}</TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button size="sm" asChild variant="outline">
                        <a href={`/admin/violations/${v.id}`}>Review</a>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </PageShell>
  );
}
