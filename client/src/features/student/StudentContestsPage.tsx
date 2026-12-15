import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Calendar, Trophy } from "lucide-react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { StatusBadge } from "@/components/ui/status-badge";
import { EmptyState, ErrorState } from "@/components/feedback/States";
import { LaboratorySkeleton } from "@/components/skeletons/Skeletons";

export function StudentContestsPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"ALL" | "LIVE" | "UPCOMING" | "COMPLETED">("ALL");

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["student-contests"],
    queryFn: async () => {
      const res = await api.get("/contests");
      return res.data?.data?.contests || res.data?.data || [];
    },
  });

  const registerMutation = useMutation({
    mutationFn: async (contestId: string) => {
      await api.post(`/contests/${contestId}/register`);
    },
    onSuccess: () => {
      toast.success("Registered for contest");
      queryClient.invalidateQueries({ queryKey: ["student-contests"] });
    },
    onError: (err: any) => {
      toast.error(err?.response?.data?.error || "Registration failed");
    },
  });

  if (isLoading) return <LaboratorySkeleton />;
  if (isError) return <ErrorState title="Could not load contests" onRetry={() => refetch()} />;

  const contests = Array.isArray(data) ? data : [];
  const filtered = filter === "ALL" ? contests : contests.filter((c: any) => c.status === filter);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Trophy className="h-5 w-5 text-accent" />
            Coding Contests
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Institutional & student-led coding competitions
          </p>
        </div>
        <div className="flex gap-1.5">
          {(["ALL", "LIVE", "UPCOMING", "COMPLETED"] as const).map((tab) => (
            <Button
              key={tab}
              type="button"
              size="sm"
              variant={filter === tab ? "orange" : "outline"}
              onClick={() => setFilter(tab)}
            >
              {tab}
            </Button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Trophy}
          title="No contests found"
          description="Upcoming and active institutional coding contests will appear here once published by the HOD."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((c: any) => (
            <div key={c.id} className="rounded-md border border-border bg-card p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-semibold truncate">{c.title}</h2>
                <StatusBadge
                  label={c.status}
                  variant={c.status === "LIVE" ? "success" : c.status === "UPCOMING" ? "info" : "neutral"}
                  dot
                />
              </div>
              {c.description && (
                <p className="text-xs text-muted-foreground line-clamp-2">{c.description}</p>
              )}
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Calendar className="h-3.5 w-3.5" />
                <span>
                  {c.startTime
                    ? new Date(c.startTime).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })
                    : "TBA"}
                </span>
              </div>
              <div className="pt-2 border-t border-border flex justify-end">
                <Button
                  type="button"
                  size="sm"
                  variant="orange"
                  disabled={registerMutation.isPending || c.status === "COMPLETED"}
                  onClick={() => registerMutation.mutate(c.id)}
                >
                  {c.status === "COMPLETED" ? "Ended" : "Register"}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
