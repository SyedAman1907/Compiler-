"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Award, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

export function MyCertificates() {
  const { data, isLoading } = useQuery({
    queryKey: ["my-certificates"],
    queryFn: async () => {
      const res = await api.get("/certificates/my");
      return res.data.data || [];
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center gap-2 mb-6">
        <Award className="h-5 w-5" />
        <h2 className="text-xl font-semibold">My Certificates</h2>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Certificate ID</TableHead>
            <TableHead>Type</TableHead>
            <TableHead>Contest</TableHead>
            <TableHead>Date</TableHead>
            <TableHead className="text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((c: any) => (
            <TableRow key={c.id}>
              <TableCell className="font-medium monospace text-xs">{c.certificateId}</TableCell>
              <TableCell>
                <Badge variant="outline" size="sm">{c.type.replace(/_/g, " ").toLowerCase()}</Badge>
              </TableCell>
              <TableCell>{c.contest?.title || "—"}</TableCell>
              <TableCell>{c.issuedAt ? new Date(c.issuedAt).toLocaleDateString() : "—"}</TableCell>
              <TableCell className="text-right">
                <Button size="sm" asChild>
                  <Link to={`/verify-certificate/${c.certificateId}`}>Verify</Link>
                </Button>
              </TableCell>
            </TableRow>
          ))}
          {data.length === 0 && (
            <TableRow>
              <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No certificates yet.</TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
