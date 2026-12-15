"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";

export function AdminStudentAllocations() {
  const [loading, setLoading] = useState(true);
  const [allocations, setAllocations] = useState<any[]>([]);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    api.get("/import/allocations/students")
      .then((res) => {
        setAllocations(res.data.data.allocations || []);
        setTotal(res.data.data.total || 0);
      })
      .catch(() => { setAllocations([]); setTotal(0); })
      .finally(() => setLoading(false));
  }, []);

  return (
    <PageShell title="Student Lab Allocations" subtitle="One row per student with assigned faculty per subject">
      <div className="flex items-center justify-between mb-4">
        <span className="text-sm text-muted-foreground">{total} total allocations</span>
      </div>
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : allocations.length === 0 ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          No student allocations found.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Reg. Number</TableHead>
                <TableHead>Student Name</TableHead>
                <TableHead className="w-1/6">Year / Sem</TableHead>
                <TableHead className="w-1/6">Group / Section</TableHead>
                <TableHead className="w-1/5">ML Faculty</TableHead>
                <TableHead className="w-1/5">CNS Faculty</TableHead>
                <TableHead className="w-1/5">Account</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {allocations.map((a) => (
                <TableRow key={a.id}>
                  <TableCell className="font-medium text-dark-espresso">{a.registrationNumber}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{a.studentName}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {a.year} / {a.semester}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {a.group} / {a.section}
                  </TableCell>
                  <TableCell>
                    <span className="text-xs text-muted-foreground block">{a.mlFacultyName || "—"}</span>
                    <span className="text-xs text-muted-foreground">{a.mlFacultyEmployeeId || ""}</span>
                  </TableCell>
                  <TableCell>
                    <span className="text-xs text-muted-foreground block">{a.cnsFacultyName || "—"}</span>
                    <span className="text-xs text-muted-foreground">{a.cnsFacultyEmployeeId || ""}</span>
                  </TableCell>
                  <TableCell>
                    <Badge variant={a.accountRegistered ? "success" : "secondary"}>
                      {a.accountRegistered ? "Registered" : "Pending"}
                    </Badge>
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
