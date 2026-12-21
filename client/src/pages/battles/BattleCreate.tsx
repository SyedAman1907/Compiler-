"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/services/api";
import { toast } from "sonner";
import { Zap, Users, Timer, ShieldAlert } from "lucide-react";

const BATTLE_MODES = [
  { value: "DUEL_1V1", label: "1v1 Solo Duel", players: 2, icon: Zap },
  { value: "TEAM", label: "2v2 Duo Battle", players: 4, icon: Users },
  { value: "TEAM", label: "3v3 Trio Battle", players: 6, icon: Users },
  { value: "TEAM", label: "4v4 Squad Battle", players: 8, icon: Users },
] as const;

const DIFFICULTIES = [
  { value: "EASY", label: "Easy" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HARD", label: "Hard" },
  { value: "MIXED", label: "Mixed" },
] as const;

export function BattleCreate() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<typeof BATTLE_MODES[number]>(BATTLE_MODES[0]);
  const [difficulty, setDifficulty] = useState<typeof DIFFICULTIES[number]>(DIFFICULTIES[1]);
  const [teamName, setTeamName] = useState("");
  const [creating, setCreating] = useState(false);

  const isTeamMode = mode.value !== "DUEL_1V1";

  const createBattle = useMutation({
    mutationFn: async () => {
      if (isTeamMode) {
        const payload = {
          title: `${mode.label} - ${difficulty.label}`,
          description: `Team-based competitive coding battle`,
          type: mode.value,
          difficulty: difficulty.value,
          timeLimitMinutes: 30,
          isPrivate: true,
          maxPlayers: mode.players,
          teamName: teamName || "My Team",
        };
        const res = await api.post("/battles/create-team", payload);
        return res.data.data;
      }
      // 1v1 duels use the plain battle endpoint (create-team only accepts TEAM).
      const payload = {
        title: `${mode.label} - ${difficulty.label}`,
        description: "Solo competitive coding duel",
        type: "DUEL_1V1",
        difficulty: difficulty.value,
        timeLimitMinutes: 30,
        isPrivate: false,
      };
      const res = await api.post("/battles", payload);
      return { battle: res.data.data, invitationCode: res.data.data?.invitationCode };
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ["battles"] });
      setCreating(false);
      const battle = data?.battle || data;
      if (isTeamMode) {
        toast.success("Team created. Share the team code with your teammates.");
        navigate(`/student/battles/${battle.id}`, {
          state: { invitationCode: data?.invitationCode || battle?.invitationCode },
        });
      } else {
        toast.success("Battle created. Share it or wait for an opponent to join.");
        navigate(`/student/battles/${battle.id}`);
      }
    },
    onError: (err: any) => {
      setCreating(false);
      toast.error(err?.response?.data?.error || "Failed to create battle");
    },
  });

  return (
    <PageShell title="Create Coding Battle" subtitle="Set up a competitive coding battle">
      <div className="max-w-2xl mx-auto">
        <Card>
          <CardHeader>
            <CardTitle>Create Battle</CardTitle>
            <CardDescription>
              Select battle mode, difficulty, and team settings.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label>Battle Mode</Label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {BATTLE_MODES.map((m) => (
                  <Button
                    key={m.value}
                    type="button"
                    variant={mode.value === m.value ? "default" : "outline"}
                    onClick={() => setMode(m)}
                    className="flex flex-col items-center gap-1 text-sm"
                  >
                    <m.icon className="h-5 w-5" />
                    <div>{m.label}</div>
                    <div className="text-xs text-muted-foreground">{m.players} players</div>
                  </Button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <Label>Difficulty</Label>
              <div className="flex gap-2">
                {DIFFICULTIES.map((d) => (
                  <Button
                    key={d.value}
                    type="button"
                    variant={difficulty.value === d.value ? "default" : "outline"}
                    onClick={() => setDifficulty(d)}
                  >
                    {d.label}
                  </Button>
                ))}
              </div>
            </div>

            {isTeamMode && (
              <div className="space-y-2">
                <Label>Team Name</Label>
                <Input
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="e.g. Alpha Squad"
                  disabled={creating}
                />
                <p className="text-xs text-muted-foreground">
                  A team invitation code will be generated. Share it with your teammates.
                </p>
              </div>
            )}

            {!isTeamMode && (
              <div className="bg-yellow-50 border border-yellow-100 rounded-lg p-3">
                <ShieldAlert className="h-4 w-4 text-yellow-600 mr-2" />
                <span className="text-sm text-yellow-800">
                  1v1 battles use skill-based matchmaking. No invitation code is required.
                </span>
              </div>
            )}
          </CardContent>

          <CardFooter>
            <Button
              onClick={() => {
                setCreating(true);
                void createBattle.mutate();
              }}
              disabled={creating || (isTeamMode && !teamName)}
              className="w-full"
            >
              {creating ? "Creating..." : isTeamMode ? "Create Team" : "Find Opponent"}
            </Button>
          </CardFooter>
        </Card>
      </div>
    </PageShell>
  );
}
