"use client";

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, Users, Clock, Zap, ArrowRight, Key } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

export function BattleArena() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [joiningId, setJoiningId] = useState<string | null>(null);

  const { data, isLoading, refetch, isFetching } = useQuery({
    queryKey: ["battles"],
    queryFn: async () => {
      const res = await api.get("/battles");
      const payload = res.data?.data;
      return Array.isArray(payload) ? payload : payload?.battles || [];
    },
    enabled: Boolean(user),
    refetchInterval: 8000,
  });
  const battles: any[] = Array.isArray(data) ? data : [];

  const joinMutation = useMutation({
    mutationFn: async (battleId: string) => {
      const res = await api.post("/battles/join", { battleId });
      return res.data.data;
    },
    onSuccess: (_d, battleId) => {
      toast.success("Joined battle");
      queryClient.invalidateQueries({ queryKey: ["battles"] });
      navigate(`/student/battles/${battleId}`);
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to join battle"),
    onSettled: () => setJoiningId(null),
  });

  if (!user) return <div className="p-4">Authentication required</div>;

  return (
    <div className="p-4 md:p-6 space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Coding Battles</h1>
          <p className="text-muted-foreground text-sm">
            Create a battle, invite your team, or join one with a code.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate("/student/battles/join")}>
            <Key className="h-3.5 w-3.5 mr-1.5" /> Join with Code
          </Button>
          <Button size="sm" onClick={() => navigate("/student/battles/create")}>
            <Plus className="h-3.5 w-3.5 mr-1.5" /> Create Battle
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <ActionCard
          title="Create Battle"
          description="1v1 duel or a 2v2 / 3v3 / 4v4 team battle with an invitation code."
          icon={<Plus className="h-4 w-4" />}
          onClick={() => navigate("/student/battles/create")}
        />
        <ActionCard
          title="Join Team"
          description="Enter the invitation code your captain shared with you."
          icon={<Key className="h-4 w-4" />}
          onClick={() => navigate("/student/battles/join")}
        />
        <ActionCard
          title="Active Battles"
          description="Open a battle you are participating in and follow it live."
          icon={<Zap className="h-4 w-4" />}
          onClick={() => navigate("/student/battles/active")}
        />
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Open Battles
        </h2>
        <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <RefreshCw className="h-4 w-4 animate-spin" /> Loading battles...
        </div>
      ) : battles.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <Zap className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">
              No battles yet. Create the first one and share the code with your classmates.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {battles.map((battle: any) => {
            const participants = battle.participants || [];
            const count = battle._count?.participants ?? participants.length;
            const isCreator = battle.creatorId === user.id;
            const alreadyIn = participants.some((p: any) => p.userId === user.id);
            const canJoin = battle.status === "WAITING" && !isCreator && !alreadyIn;
            return (
              <Card key={battle.id}>
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-sm font-semibold leading-tight">{battle.title}</CardTitle>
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
                  </div>
                  <CardDescription className="text-xs">
                    {battle.description || "No description"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pb-2 text-xs text-muted-foreground space-y-1">
                  <div className="flex items-center gap-3">
                    <span className="flex items-center gap-1">
                      <Users className="h-3 w-3" /> {count}/{battle.maxParticipants || "∞"}
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {battle.timeLimitMinutes || 30} min
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {battle.type}
                    </Badge>
                  </div>
                  {battle.invitationCode && (
                    <p className="font-mono">Code: {battle.invitationCode}</p>
                  )}
                </CardContent>
                <CardFooter className="flex gap-2">
                  {canJoin ? (
                    <Button
                      size="sm"
                      className="flex-1"
                      disabled={joinMutation.isPending}
                      onClick={() => {
                        setJoiningId(battle.id);
                        joinMutation.mutate(battle.id);
                      }}
                    >
                      {joiningId === battle.id ? "Joining..." : "Join Battle"}
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="flex-1"
                      onClick={() => navigate(`/student/battles/${battle.id}`)}
                    >
                      {alreadyIn || isCreator ? "Open Battle" : "View"} <ArrowRight className="h-3 w-3 ml-1" />
                    </Button>
                  )}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ActionCard({
  title,
  description,
  icon,
  onClick,
}: {
  title: string;
  description: string;
  icon: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="text-left group">
      <Card className="h-full transition-colors group-hover:border-[#FF6D24]">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <span className="text-[#FF6D24]">{icon}</span>
            {title}
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-muted-foreground">{description}</CardContent>
      </Card>
    </button>
  );
}
