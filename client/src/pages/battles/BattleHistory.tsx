"use client";

import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";
import { Clock, Trophy, Search, Users, RefreshCw } from "lucide-react";

export function BattleHistory() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const { data: battles, isLoading } = useQuery({
    queryKey: ["battles", { userId: user?.id }],
    queryFn: async () => {
      const res = await api.get("/battles", {
        params: { userId: user?.id },
      });
      return res.data.data.battles || [];
    },
    enabled: Boolean(user),
  });

  const refetch = useMutation({
    mutationFn: async () => {
      const res = await api.get("/battles", {
        params: { userId: user?.id },
      });
      return res.data.data.battles || [];
    },
    onSuccess: (data) => {
      queryClient.setQueryData(["battles", { userId: user?.id }], { battles: data, total: data.length });
    },
  });

  const filtered = battles?.filter((b: any) => {
    const q = search.toLowerCase();
    if (q && !b.title.toLowerCase().includes(q) && !b.slug.toLowerCase().includes(q)) return false;
    if (statusFilter && b.status !== statusFilter) return false;
    return true;
  }) || [];

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4 flex items-center justify-center">Loading battles...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Battle History</h1>
          <p className="text-muted-foreground">Your competitive coding battle records</p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={() => refetch.mutate()}>
            <RefreshCw className="h-3 w-3 mr-1" /> Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-4">
        <div className="flex items-center gap-2">
          <Search className="h-4 w-4 text-muted-foreground mr-2" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search battles..."
            className="w-64"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="input input-bordered w-48"
        >
          <option value="">All Statuses</option>
          <option value="WAITING">Waiting</option>
          <option value="STARTED">Started</option>
          <option value="LIVE">Live</option>
          <option value="COMPLETED">Completed</option>
          <option value="DRAW">Draw</option>
          <option value="FORFEITED">Forfeited</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      <Separator />

      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Users className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-sm font-medium">No battles found</h3>
          <p className="text-sm text-muted-foreground">
            Create or join a battle to see your history here.
          </p>
        </div>
      ) : (
        <div className="-mx-4 overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Battle</TableHead>
                <TableHead className="text-center">Type</TableHead>
                <TableHead className="text-center">Status</TableHead>
                <TableHead className="text-center">Opponent</TableHead>
                <TableHead className="text-right">Your Score</TableHead>
                <TableHead className="text-right">Opponent Score</TableHead>
                <TableHead className="text-right">Result</TableHead>
                <TableHead className="text-right">Date</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((b: any) => {
                const opponent = b.participants?.find((p: any) => p.userId !== user.id)?.user;
                const myParticipant = b.participants?.find((p: any) => p.userId === user.id);
                const isWin =
                  b.status === "COMPLETED" &&
                  myParticipant &&
                  opponent &&
                  myParticipant.score > (opponent as any)?.score;
                const isLoss =
                  b.status === "COMPLETED" &&
                  myParticipant &&
                  opponent &&
                  myParticipant.score < (opponent as any)?.score;
                const isDraw = b.status === "DRAW" || b.status === "COMPLETED" && myParticipant?.score === opponent?.score;
                return (
                  <TableRow key={b.id} className="hover:bg-muted/50">
                    <TableCell className="font-medium text-sm">
                      {b.title}
                      <p className="text-[10px] text-muted-foreground">{b.slug}</p>
                    </TableCell>
                    <TableCell className="text-center text-xs">
                      <Badge variant="outline">{b.type}</Badge>
                    </TableCell>
                    <TableCell className="text-center text-xs">
                      <Badge
                        variant={
                          b.status === "COMPLETED"
                            ? "success"
                            : b.status === "LIVE" || b.status === "STARTED"
                            ? "default"
                            : b.status === "CANCELLED"
                            ? "destructive"
                            : "outline"
                        }
                      >
                        {b.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm">
                      {opponent?.fullName || opponent?.registrationNumber || "Unknown"}
                      <p className="text-[10px] text-muted-foreground">{opponent?.registrationNumber || ""}</p>
                    </TableCell>
                    <TableCell className="text-right text-sm font-mono">
                      {myParticipant?.score ?? "-"}
                    </TableCell>
                    <TableCell className="text-right text-sm font-mono">
                      {opponent?.score ?? "-"}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {isWin ? (
                        <span className="text-green-600 font-semibold">Win</span>
                      ) : isLoss ? (
                        <span className="text-red-600 font-semibold">Loss</span>
                      ) : isDraw ? (
                        <span className="text-yellow-600 font-semibold">Draw</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      <Clock className="h-3 w-3 mr-1" />
                      {new Date(b.createdAt).toLocaleDateString()}
                    </TableCell>
                  </TableRow>
                )}
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
