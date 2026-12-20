"use client";

import { useEffect, useState } from "react";
import { PageShell } from "@/components/PageShell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Plus, Search } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function AdminBattleManagementPage() {
  const [loading, setLoading] = useState(true);
  const [battles, setBattles] = useState<any[]>([]);
  const [search, setSearch] = useState("");

  useEffect(() => {
    setLoading(true);
    api
      .get("/api/battles/")
      .then((res) => {
        setBattles(res.data?.data?.battles || res.data?.data || []);
        setLoading(false);
      })
      .catch((err) => {
        setError(err?.response?.data?.message || "Failed to load battles");
        setLoading(false);
      });
  }, []);

  const [error, setError] = useState<string | null>(null);

  const filtered = battles.filter(
    (b) =>
      !search ||
      b.title?.toLowerCase().includes(search.toLowerCase()) ||
      b.battleId?.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <PageShell title="Battle Management" subtitle="Manage coding battles and competitions">
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <div className="flex items-center justify-center py-20 text-muted-foreground text-sm">
          {error}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-xl font-bold tracking-tight">Battle Management</h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                Manage coding battles and competitions
              </p>
            </div>
            <Button variant="orange" size="sm" asChild>
              <button>
                <Plus className="h-3.5 w-3.5 mr-1.5" />
                Create Battle
              </button>
            </Button>
          </div>

          <div className="relative w-72">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Search battles..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 w-full rounded border border-input bg-background px-3 py-2 text-sm"
            />
          </div>

          <div className="rounded-xl border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Battle ID</TableHead>
                  <TableHead>Title</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Participants</TableHead>
                  <TableHead className="w-24">Created</TableHead>
                  <TableHead className="w-32">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center">
                      <p className="text-muted-foreground text-sm">No battles found.</p>
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((battle: any) => (
                    <TableRow key={battle.battleId || battle.id}>
                      <TableCell className="font-mono text-xs">{battle.battleId || battle.id}</TableCell>
                      <TableCell className="font-medium">{battle.title}</TableCell>
                      <TableCell className="text-xs">
                        <Badge variant="outline">{battle.battleType || battle.type || "DUEL_1V1"}</Badge>
                      </TableCell>
                      <TableCell className="text-xs">
                        <Badge variant={battle.status === "COMPLETED" ? "success" : battle.status === "LIVE" ? "accent" : "secondary"}>
                          {battle.status || "DRAFT"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-xs">{battle.participantCount || 0}</TableCell>
                      <TableCell className="text-xs">
                        {new Date(battle.createdAt || battle.startedAt || Date.now()).toLocaleDateString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center gap-1">
                          <Button size="sm" variant="outline" asChild>
                            <button>Details</button>
                          </Button>
                          <Button size="sm" variant="outline" asChild>
                            <button>Edit</button>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </PageShell>
  );
}
