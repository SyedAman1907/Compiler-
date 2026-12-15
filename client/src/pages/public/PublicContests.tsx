"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Trophy, Clock, Users, Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";

export function PublicContests() {
  const { data, isLoading } = useQuery({
    queryKey: ["public-contests"],
    queryFn: async () => {
      const res = await api.get("/contests");
      return res.data.data.contests || [];
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-xl font-semibold">Public Contests</h2>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Title</TableHead>
            <TableHead>Club</TableHead>
            <TableHead>Lead</TableHead>
            <TableHead>Starts At</TableHead>
            <TableHead>Duration</TableHead>
            <TableHead>Registrations</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((c: any) => (
            <TableRow key={c.id}>
              <TableCell className="font-medium">{c.title}</TableCell>
              <TableCell>{c.organizerClub?.name || "—"}</TableCell>
              <TableCell>{c.contestLead?.fullName || "—"}</TableCell>
              <TableCell>{c.contestStartAt ? new Date(c.contestStartAt).toLocaleString() : "—"}</TableCell>
              <TableCell>{c.durationMinutes} min</TableCell>
              <TableCell>{c._count?.registrations || 0}</TableCell>
              <TableCell>
                <Badge variant={c.status === "LIVE" ? "default" : "secondary"}>
                  {c.status.replace(/_/g, " ").toLowerCase()}
                </Badge>
              </TableCell>
              <TableCell className="text-right">
                <Button variant="outline" size="sm">View</Button>
              </TableCell>
            </TableRow>
          ))}
          {data.length === 0 && (
            <TableRow>
              <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                No contests available.
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
    </div>
  );
}
