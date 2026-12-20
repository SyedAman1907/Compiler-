"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Trophy, Clock, Users, Loader2, Play } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

const STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft", PENDING_APPROVAL: "Pending Approval", APPROVED: "Approved",
  REGISTRATION_OPEN: "Registration Open", UPCOMING: "Upcoming", LIVE: "Live",
  COMPLETED: "Completed", RESULTS_PUBLISHED: "Results Published", REJECTED: "Rejected", CANCELLED: "Cancelled",
};

export function ContestArena() {
  const [tab, setTab] = useState<"all" | "live" | "upcoming" | "completed" | "registered">("all");
  const { data, isLoading } = useQuery({
    queryKey: ["contest-arena", tab],
    queryFn: async () => {
      const res = await api.get("/contests", { params: { status: tab === "all" ? undefined : tab.toUpperCase() } });
      return res.data.data.contests || [];
    },
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  const tabs = [
    { key: "all" as const, label: "All" },
    { key: "live" as const, label: "Live" },
    { key: "upcoming" as const, label: "Upcoming" },
    { key: "completed" as const, label: "Completed" },
    { key: "registered" as const, label: "Registered" },
  ];

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Contest Arena</h2>
          <p className="text-sm text-muted-foreground">Browse and join coding contests.</p>
        </div>
        <Button asChild>
          <Link to="/organizer/contests/create">Create Contest</Link>
        </Button>
      </div>

      <div className="flex gap-2 mb-6 overflow-x-auto">
        {tabs.map((t) => (
          <Button
            key={t.key}
            variant={tab === t.key ? "default" : "outline"}
            onClick={() => setTab(t.key)}
            className="whitespace-nowrap"
          >
            {t.label}
          </Button>
        ))}
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        {data.map((c: any) => (
          <Card key={c.id}>
            <CardContent className="p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-semibold">{c.title}</h3>
                <Badge variant={c.status === "LIVE" ? "default" : "secondary"}>
                  {STATUS_LABELS[c.status] || c.status}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground mb-4">{c.organizerClub?.name || "RGMCSE"} • Lead: {c.contestLead?.fullName || "—"}</p>
              <div className="grid grid-cols-3 gap-2 text-xs mb-4">
                <div>
                  <div className="text-muted-foreground">Starts</div>
                  <div>{c.contestStartAt ? new Date(c.contestStartAt).toLocaleDateString() : "—"}</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Duration</div>
                  <div>{c.durationMinutes} min</div>
                </div>
                <div>
                  <div className="text-muted-foreground">Registered</div>
                  <div>{c._count?.registrations || 0}</div>
                </div>
              </div>
              <CardFooter>
                <Button
                  className="w-full"
                  disabled={c.contestLeadId === "me" || c.status !== "REGISTRATION_OPEN" && c.status !== "APPROVED"}
                  onClick={() => {
                    // register
                    api.post(`/contests/${c.id}/register`).then(() => {
                      toast.success("Registered for contest!");
                    }).catch(() => {});
                  }}
                >
                  {c.status === "REGISTRATION_OPEN" ? "Register" : c.status === "LIVE" ? "Join" : "Coming Soon"}
                </Button>
              </CardFooter>
            </CardContent>
          </Card>
        ))}
        {data.length === 0 && (
          <div className="col-span-3 text-center py-20 text-muted-foreground">
            <Trophy className="mx-auto h-10 w-10 opacity-20 mb-4" />
            <h3 className="font-medium">No contests found</h3>
            <p className="text-sm">No contests match the selected filter.</p>
          </div>
        )}
      </div>
    </div>
  );
}
