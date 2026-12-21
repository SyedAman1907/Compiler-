"use client";

import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";
import { Monitor, RefreshCw } from "lucide-react";

export function BattleActive() {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [refreshKey, setRefreshKey] = useState(0);

  const { data, isLoading } = useQuery({
    queryKey: ["active-battles", user?.id],
    queryFn: async () => {
      const res = await api.get("/battles/active", {
        params: { userId: user?.id },
      });
      return res.data.data || [];
    },
    enabled: Boolean(user),
  });

  const handleRefresh = () => {
    setRefreshKey((k) => k + 1);
  };

  if (isLoading) return <div className="p-4">Loading active battles...</div>;

  return (
    <PageShell title="Active Battles" subtitle="Battles you are currently participating in">
      <div className="max-w-4xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold">Active Battles</h1>
            <p className="text-muted-foreground">Track your ongoing competitive coding battles.</p>
          </div>
          <div className="flex gap-2">
            <Button onClick={handleRefresh}>
              <RefreshCw className="h-4 w-4 mr-2" /> Refresh
            </Button>
          </div>
        </div>

        {!data || data.length === 0 ? (
          <Card>
            <CardContent className="py-12 text-center">
              <Monitor className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
              <p className="text-muted-foreground">No active battles found.</p>
              <p className="text-xs text-muted-foreground mt-2">
                Create or join a battle to see it here.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Your Active Battles</CardTitle>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Battle</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Participants</TableHead>
                    <TableHead>Time Limit</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.map((battle: any) => (
                    <TableRow key={battle.id}>
                      <TableCell className="font-medium">{battle.title}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{battle.type}</Badge>
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            battle.status === "STARTED"
                              ? "default"
                              : battle.status === "COMPLETED"
                              ? "secondary"
                              : "outline"
                          }
                        >
                          {battle.status}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {battle._count?.participants || 0}/{battle.maxParticipants || 0}
                      </TableCell>
                      <TableCell>{battle.timeLimitMinutes} min</TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          onClick={() => navigate(`/student/battles/${battle.id}`)}
                          disabled={battle.status !== "STARTED" && battle.status !== "WAITING"}
                        >
                          <Monitor className="h-3 w-3 mr-1" /> Open Battle
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}
      </div>
    </PageShell>
  );
}