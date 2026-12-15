"use client";

import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Users, Clock } from "lucide-react";

export function RegistrationManagement() {
  const { contestId } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["contest-registrations", contestId],
    queryFn: async () => {
      const res = await api.get(`/contests/${contestId}/registrations`);
      return res.data.data || [];
    },
    enabled: !!contestId,
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Registration Management</h2>
          <p className="text-sm text-muted-foreground">Manage contest participants.</p>
        </div>
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5" />
          <span className="text-sm font-medium">{data?.length || 0} registered</span>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Registered Participants</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Reg No.</TableHead>
                  <TableHead>Section</TableHead>
                  <TableHead>Registered At</TableHead>
                  <TableHead>Attended</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-medium">{r.user?.fullName || "—"}</TableCell>
                    <TableCell>{r.user?.registrationNumber || "—"}</TableCell>
                    <TableCell>{r.user?.section || "—"}</TableCell>
                    <TableCell>{r.registeredAt ? new Date(r.registeredAt).toLocaleString() : "—"}</TableCell>
                    <TableCell>{r.isAttended ? "Yes" : "No"}</TableCell>
                  </TableRow>
                ))}
                {data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">No registrations yet.</TableCell>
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
