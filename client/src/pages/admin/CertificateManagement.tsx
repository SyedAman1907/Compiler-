"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Award, Users } from "lucide-react";

export function CertificateManagement() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin-certificates"],
    queryFn: async () => {
      const res = await api.get("/certificates");
      return res.data.data.certificates || [];
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Certificate Management</h2>
          <p className="text-sm text-muted-foreground">Manage issued certificates.</p>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Certificates</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Certificate ID</TableHead>
                  <TableHead>Student</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Contest</TableHead>
                  <TableHead>Issued At</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((c: any) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-medium monospace text-xs">{c.certificateId}</TableCell>
                    <TableCell>{c.user?.fullName || "—"}</TableCell>
                    <TableCell>
                      <Badge variant="outline" size="sm">{c.type.replace(/_/g, " ").toLowerCase()}</Badge>
                    </TableCell>
                    <TableCell>{c.contest?.title || "—"}</TableCell>
                    <TableCell>{c.issuedAt ? new Date(c.issuedAt).toLocaleDateString() : "—"}</TableCell>
                  </TableRow>
                ))}
                {data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No certificates found.</TableCell>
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
