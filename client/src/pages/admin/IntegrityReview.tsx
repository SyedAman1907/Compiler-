"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, ShieldCheck, AlertCircle, Users } from "lucide-react";

const SEVERITY_VARIANT: Record<string, string> = {
  LOW: "secondary", MEDIUM: "warning", HIGH: "destructive", CRITICAL: "destructive",
};

export function IntegrityReview() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin-integrity"],
    queryFn: async () => {
      const res = await api.get("/integrity/events");
      return res.data.data.events || [];
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Integrity Review</h2>
          <p className="text-sm text-muted-foreground">Review suspicious contest activities.</p>
        </div>
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-5 w-5" />
          <span className="text-sm font-medium">{data?.length || 0} events</span>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Integrity Events</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Student</TableHead>
                  <TableHead>Contest</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Severity</TableHead>
                  <TableHead>Time</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((e: any) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-medium">{e.user?.fullName || "—"}</TableCell>
                    <TableCell>{e.contest?.title || "—"}</TableCell>
                    <TableCell className="text-xs">{e.type}</TableCell>
                    <TableCell>
                      <Badge variant={(SEVERITY_VARIANT[e.severity as keyof typeof SEVERITY_VARIANT] || "secondary") as any} size="sm">
                        {e.severity}
                      </Badge>
                    </TableCell>
                    <TableCell>{e.createdAt ? new Date(e.createdAt).toLocaleString() : "—"}</TableCell>
                  </TableRow>
                ))}
                {data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No integrity events.</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
