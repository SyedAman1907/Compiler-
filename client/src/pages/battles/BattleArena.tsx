"use client";

import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, RefreshCw, Users, Clock, Zap, ArrowRight, Key, Eye, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";
import { StudentDetailsDrawer } from "@/components/StudentDetailsDrawer";

type BattleTab = "available" | "active" | "completed" | "history";

export function BattleArena() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const [tab, setTab] = useState<BattleTab>("available");
  const [inspectBattle, setInspectBattle] = useState<any | null>(null);
  const [inspectStudentId, setInspectStudentId] = useState<string | null>(null);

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

  const isTestTitle = (t?: string) => /\b(e2e|smoke|dummy|__test__)\b/i.test(String(t || ""));

  const filteredBattles = battles.filter((b: any) => {
    const participants = b.participants || [];
    const isCreator = b.creatorId === user.id;
    const alreadyIn = participants.some((p: any) => p.userId === user.id);
    const count = b._count?.participants ?? participants.length;
    const maxP = b.maxParticipants || 2;

    if (tab === "available") {
      return (
        b.status === "WAITING" &&
        !isTestTitle(b.title) &&
        count < maxP
      );
    }
    if (tab === "active") {
      return (isCreator || alreadyIn) && (b.status === "WAITING" || b.status === "STARTED");
    }
    if (tab === "completed") {
      return b.status === "COMPLETED" || b.status === "DRAW";
    }
    return ["COMPLETED", "CANCELLED", "DRAW", "FORFEITED"].includes(b.status);
  });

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

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {([
            { key: "available", label: "Available Battles" },
            { key: "active", label: "My Active Battles" },
            { key: "completed", label: "Completed Battles" },
            { key: "history", label: "Battle History" },
          ] as const).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors ${
                tab === t.key
                  ? "border-[#064E3B] bg-[#064E3B] text-white"
                  : "border-border bg-card text-foreground hover:bg-secondary/50"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <Button variant="ghost" size="sm" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${isFetching ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      {isLoading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <RefreshCw className="h-4 w-4 animate-spin" /> Loading battles...
        </div>
      ) : filteredBattles.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center">
            <Zap className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
            <p className="text-sm text-muted-foreground">
              {tab === "available"
                ? "No eligible waiting battles right now. Create one and share the invitation code!"
                : "No battles found in this category."}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredBattles.map((battle: any) => {
            const participants = battle.participants || [];
            const count = battle._count?.participants ?? participants.length;
            const maxP = battle.maxParticipants || 2;
            const openSlots = Math.max(0, maxP - count);
            const isCreator = battle.creatorId === user.id;
            const alreadyIn = participants.some((p: any) => p.userId === user.id);
            const canJoin = battle.status === "WAITING" && !isCreator && !alreadyIn && openSlots > 0;
            const showCode = Boolean(battle.invitationCode && (!battle.isPrivate || isCreator || alreadyIn));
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
                    Creator: {battle.creator?.fullName || "Student"} • {battle.difficulty || "MEDIUM"}
                  </CardDescription>
                </CardHeader>
                <CardContent className="pb-2 text-xs text-muted-foreground space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="flex items-center gap-1">
                      <Users className="h-3 w-3" /> {count}/{maxP} ({openSlots} open)
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3 w-3" /> {battle.timeLimitMinutes || 30} min
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {battle.type}
                    </Badge>
                  </div>
                  {showCode && (
                    <p className="font-mono text-foreground">Code: {battle.invitationCode}</p>
                  )}
                </CardContent>
                <CardFooter className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setInspectBattle(battle)}
                    title="View Participants"
                    aria-label="View Participants"
                  >
                    <Eye className="h-3.5 w-3.5" />
                  </Button>
                  {canJoin ? (
                    <Button
                      size="sm"
                      variant="orange"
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

      {inspectBattle && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-md rounded-xl border border-border bg-card shadow-xl overflow-hidden">
            <div className="flex items-center justify-between bg-[#063D32] px-4 py-3 text-white">
              <div>
                <h3 className="text-sm font-bold">{inspectBattle.title}</h3>
                <p className="text-[11px] text-emerald-100">
                  {inspectBattle.type} • {inspectBattle.difficulty || "MEDIUM"} • {inspectBattle.status}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectBattle(null)}
                className="rounded p-1 hover:bg-white/10"
                aria-label="Close participants"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-4 space-y-2 max-h-80 overflow-y-auto">
              {(inspectBattle.participants || []).length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">No participants yet.</p>
              ) : (
                (inspectBattle.participants || []).map((p: any) => (
                  <div
                    key={p.userId || p.id}
                    className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{p.user?.fullName || "Participant"}</p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {p.user?.registrationNumber || ""} • Team {p.team || "A"}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2"
                      onClick={() =>
                        setInspectStudentId(p.user?.registrationNumber || p.userId)
                      }
                      title="View Student Details"
                    >
                      <Eye className="h-3.5 w-3.5 mr-1" /> Details
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <StudentDetailsDrawer
        identifier={inspectStudentId}
        battleId={inspectBattle?.id}
        onClose={() => setInspectStudentId(null)}
      />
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
