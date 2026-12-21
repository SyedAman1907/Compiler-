"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { toast } from "sonner";
import { Zap, Users, Shield, Globe, Lock, CheckCircle2, Swords } from "lucide-react";

const BATTLE_MODES = [
  { id: "1v1", type: "DUEL_1V1", label: "1v1 Solo Duel", teamSize: "1 per team", players: 2, icon: Zap },
  { id: "2v2", type: "TEAM", label: "2v2 Duo Battle", teamSize: "2 per team", players: 4, icon: Users },
  { id: "3v3", type: "TEAM", label: "3v3 Trio Battle", teamSize: "3 per team", players: 6, icon: Users },
  { id: "4v4", type: "TEAM", label: "4v4 Squad Battle", teamSize: "4 per team", players: 8, icon: Swords },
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
  const [selectedMode, setSelectedMode] = useState<(typeof BATTLE_MODES)[number]>(BATTLE_MODES[0]);
  const [difficulty, setDifficulty] = useState<(typeof DIFFICULTIES)[number]>(DIFFICULTIES[1]);
  const [matchType, setMatchType] = useState<"PRIVATE" | "PUBLIC">("PRIVATE");
  const [title, setTitle] = useState("");
  const [timeLimitMinutes, setTimeLimitMinutes] = useState(30);

  const createBattle = useMutation({
    mutationFn: async () => {
      if (matchType === "PUBLIC" && selectedMode.id === "1v1") {
        const res = await api.post("/battles", {
          title: title.trim() || `${selectedMode.label} — ${difficulty.label}`,
          description: "Public matchmaking duel",
          type: "DUEL_1V1",
          difficulty: difficulty.value,
          timeLimitMinutes,
          isPrivate: false,
        });
        return res.data.data;
      }

      const res = await api.post("/battles", {
        title: title.trim() || `${selectedMode.label} — ${difficulty.label}`,
        description: `${matchType === "PRIVATE" ? "Private" : "Public"} ${selectedMode.label}`,
        type: selectedMode.type,
        difficulty: difficulty.value,
        timeLimitMinutes,
        maxPlayers: selectedMode.players,
        isPrivate: matchType === "PRIVATE",
      });
      return res.data.data;
    },
    onSuccess: (data: any) => {
      void queryClient.invalidateQueries({ queryKey: ["battles"] });
      const battle = data?.battle || data;
      toast.success("Battle lobby created! Share the invitation code with participants.");
      navigate(`/student/battles/${battle.id}`);
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Failed to create battle");
    },
  });

  return (
    <div className="space-y-5 max-w-6xl mx-auto">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-foreground">Create Coding Battle</h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Configure battle mode, difficulty, and match visibility. All private battles generate one shared invitation code.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Configuration */}
        <div className="lg:col-span-8 rounded-lg border border-border bg-card p-5 space-y-6">
          {/* Battle Mode */}
          <div className="space-y-2.5">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              1. Battle Mode
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {BATTLE_MODES.map((m) => {
                const selected = selectedMode.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSelectedMode(m)}
                    className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                      selected
                        ? "border-primary bg-primary/5 ring-1 ring-primary"
                        : "border-border bg-card hover:bg-secondary/50"
                    }`}
                  >
                    <div
                      className={`h-10 w-10 shrink-0 rounded-md flex items-center justify-center ${
                        selected ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"
                      }`}
                    >
                      <m.icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-foreground">{m.label}</span>
                        {selected && <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {m.teamSize} • {m.players} players total
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Difficulty */}
          <div className="space-y-2.5">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              2. Difficulty
            </Label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {DIFFICULTIES.map((d) => {
                const selected = difficulty.value === d.value;
                return (
                  <button
                    key={d.value}
                    type="button"
                    onClick={() => setDifficulty(d)}
                    className={`h-10 rounded-md border px-3 text-sm font-medium transition-colors ${
                      selected
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-border bg-card text-foreground hover:bg-secondary/60"
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Match Type */}
          <div className="space-y-2.5">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              3. Match Type
            </Label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setMatchType("PRIVATE")}
                className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                  matchType === "PRIVATE"
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border bg-card hover:bg-secondary/50"
                }`}
              >
                <Lock className="h-4 w-4 mt-0.5 text-primary shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-foreground">Private Battle (Invitation Code)</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Generates one shared battle code for teammates and opponents.
                  </p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setMatchType("PUBLIC")}
                className={`flex items-start gap-3 rounded-lg border p-3.5 text-left transition-colors ${
                  matchType === "PUBLIC"
                    ? "border-primary bg-primary/5 ring-1 ring-primary"
                    : "border-border bg-card hover:bg-secondary/50"
                }`}
              >
                <Globe className="h-4 w-4 mt-0.5 text-accent shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-foreground">Public Battle (Matchmaking)</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Open lobby visible to eligible peers in the Battle Arena.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* Optional Title & Duration */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="battle-title" className="text-xs font-semibold">
                Battle Title (Optional)
              </Label>
              <Input
                id="battle-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`${selectedMode.label} — ${difficulty.label}`}
                className="h-10"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="battle-duration" className="text-xs font-semibold">
                Duration (Minutes)
              </Label>
              <select
                id="battle-duration"
                value={timeLimitMinutes}
                onChange={(e) => setTimeLimitMinutes(Number(e.target.value))}
                className="h-10 w-full rounded-md border border-border bg-card px-3 text-sm"
              >
                <option value={15}>15 min</option>
                <option value={30}>30 min</option>
                <option value={45}>45 min</option>
                <option value={60}>60 min</option>
              </select>
            </div>
          </div>
        </div>

        {/* Right: Live Battle Configuration Summary */}
        <div className="lg:col-span-4 rounded-lg border border-border bg-card p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-border pb-3">
            <h2 className="text-sm font-bold text-foreground">Battle Summary</h2>
            <Badge variant="outline">{selectedMode.id.toUpperCase()}</Badge>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Mode</dt>
              <dd className="font-semibold text-foreground">{selectedMode.label}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Team Capacity</dt>
              <dd className="font-semibold text-foreground">
                {selectedMode.teamSize} ({selectedMode.players} total)
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Difficulty</dt>
              <dd className="font-semibold text-foreground">{difficulty.label}</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Match Type</dt>
              <dd className="font-semibold text-foreground">
                {matchType === "PRIVATE" ? "Private (Shared Code)" : "Public Matchmaking"}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-muted-foreground">Time Limit</dt>
              <dd className="font-semibold text-foreground">{timeLimitMinutes} minutes</dd>
            </div>
          </dl>

          <div className="rounded-md border border-border bg-secondary/40 p-3 text-xs text-muted-foreground flex items-start gap-2">
            <Shield className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <span>
              Mandatory fullscreen and 3-strike anti-cheating apply once the battle starts.
            </span>
          </div>

          <Button
            type="button"
            variant="orange"
            className="w-full h-11 text-sm font-semibold"
            disabled={createBattle.isPending}
            onClick={() => createBattle.mutate()}
          >
            {createBattle.isPending ? "Creating Battle Lobby..." : "Create Battle Lobby"}
          </Button>
        </div>
      </div>
    </div>
  );
}
