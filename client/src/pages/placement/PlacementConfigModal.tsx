import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { History, RotateCcw, Save, Settings, X } from "lucide-react";
import { api } from "@/services/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";

interface Props {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}

function sumObj(o: Record<string, number>) {
  return Math.round(Object.values(o).reduce((a, b) => a + (Number(b) || 0), 0) * 100) / 100;
}

export function PlacementConfigModal({ open, onClose, onSaved }: Props) {
  const [draft, setDraft] = useState<any>(null);
  const [reason, setReason] = useState("");
  const [previewRows, setPreviewRows] = useState<any[] | null>(null);
  const [tab, setTab] = useState<"weights" | "targets" | "history">("weights");

  const { data: policyData, refetch } = useQuery({
    queryKey: ["placement-policy"],
    queryFn: async () => (await api.get("/placement-leaderboard/policy")).data?.data,
    enabled: open,
  });

  const { data: historyData } = useQuery({
    queryKey: ["placement-policy-history"],
    queryFn: async () => (await api.get("/placement-leaderboard/policy/history")).data?.data,
    enabled: open && tab === "history",
  });

  useEffect(() => {
    if (policyData) {
      setDraft({ ...policyData });
      setPreviewRows(null);
    }
  }, [policyData]);

  const previewMut = useMutation({
    mutationFn: async () => (await api.post("/placement-leaderboard/policy/preview", draft)).data?.data,
    onSuccess: (d: any) => {
      setPreviewRows(d?.changes || []);
      toast.success(`Preview ready (${d?.totalAffected ?? 0} students affected)`);
    },
    onError: (e: any) => toast.error(e?.response?.data?.error || "Preview failed"),
  });

  const saveMut = useMutation({
    mutationFn: async () => (await api.put("/placement-leaderboard/policy", { ...draft, reason })).data?.data,
    onSuccess: () => {
      toast.success("New policy version saved (historical snapshots preserved)");
      setReason("");
      void refetch();
      onSaved();
      onClose();
    },
    onError: (e: any) => toast.error(e?.response?.data?.error || "Failed to save policy"),
  });

  const restoreMut = useMutation({
    mutationFn: async () => (await api.post("/placement-leaderboard/policy/restore-defaults")).data?.data,
    onSuccess: () => {
      toast.success("Restored default university ranking policy");
      void refetch();
      onSaved();
    },
    onError: (e: any) => toast.error(e?.response?.data?.error || "Failed to restore defaults"),
  });

  if (!open || !draft) return null;

  const relSum = sumObj(draft.relativeWeights || {});
  const absSum = sumObj(draft.absoluteWeights || {});
  const rdySum = sumObj(draft.readinessWeights || {});
  const sumsValid = Math.abs(relSum - 100) < 0.01 && Math.abs(absSum - 100) < 0.01 && Math.abs(rdySum - 100) < 0.01;

  const updateGroup = (group: string, key: string, value: string) => {
    setDraft((prev: any) => ({
      ...prev,
      [group]: { ...prev[group], [key]: Number(value) },
    }));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 font-['Nunito',sans-serif]">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#2D493B]/20 bg-[#FAF7F2] dark:bg-zinc-950 text-[#2D493B] dark:text-[#F3EADB] shadow-2xl">
        <div className="flex items-center justify-between bg-[#2D493B] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-[#F3EADB]" />
            <h2 className="font-['Quicksand',sans-serif] text-base font-bold !text-[#F3EADB]">
              Placement Ranking Configuration (v{draft.version})
            </h2>
          </div>
          <button type="button" onClick={onClose} className="text-[#F3EADB]/80 hover:text-[#F3EADB]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2 border-b border-[#2D493B]/15 px-5 pt-3 pb-2 text-xs">
          {(["weights", "targets", "history"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1.5 font-semibold capitalize ${
                tab === t ? "bg-[#2D493B] text-[#F3EADB]" : "bg-[#F3EADB]/70 dark:bg-zinc-800"
              }`}
            >
              {t === "history" ? "Versions & Audit" : t}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {tab === "weights" && (
            <>
              <WeightSection
                title="Relative Laboratory Weights"
                total={relSum}
                obj={draft.relativeWeights}
                onChange={(k, v) => updateGroup("relativeWeights", k, v)}
              />
              <WeightSection
                title="Absolute Score Weights"
                total={absSum}
                obj={draft.absoluteWeights}
                onChange={(k, v) => updateGroup("absoluteWeights", k, v)}
              />
              <WeightSection
                title="Placement Readiness Weights"
                total={rdySum}
                obj={draft.readinessWeights}
                onChange={(k, v) => updateGroup("readinessWeights", k, v)}
              />
              <div>
                <label className="font-semibold block mb-1">Change Reason (Audit Log)</label>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Describe why scoring weights were adjusted..."
                  className="h-8 text-xs"
                />
              </div>
              {previewRows && (
                <div className="rounded-lg border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-3">
                  <div className="font-bold mb-1.5">Preview Score Changes ({previewRows.length} shown)</div>
                  {previewRows.length === 0 ? (
                    <p className="opacity-65">No score/rank changes under this configuration.</p>
                  ) : (
                    <div className="max-h-36 overflow-y-auto space-y-1">
                      {previewRows.slice(0, 15).map((r) => (
                        <div key={r.registrationNumber} className="flex justify-between font-mono text-[11px]">
                          <span>{r.registrationNumber}</span>
                          <span>
                            {r.beforeScore ?? "—"} → {r.afterScore ?? "—"} (Rank {r.beforeRank ?? "—"} → {r.afterRank ?? "—"})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === "targets" && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <Field label="Weekly Lab Target" value={draft.weeklyTarget} onChange={(v) => setDraft({ ...draft, weeklyTarget: Number(v) })} />
              <Field label="Monthly Active Days Target" value={draft.monthlyActiveDayTarget} onChange={(v) => setDraft({ ...draft, monthlyActiveDayTarget: Number(v) })} />
              <Field label="Practice Weighted Target" value={draft.practiceWeightedTarget} onChange={(v) => setDraft({ ...draft, practiceWeightedTarget: Number(v) })} />
              <Field label="Min Evaluation Coverage %" value={draft.minEvaluationCoveragePct} onChange={(v) => setDraft({ ...draft, minEvaluationCoveragePct: Number(v) })} />
              <Field label="Min Solved for Speed Rank" value={draft.minSolvedForSpeedRank} onChange={(v) => setDraft({ ...draft, minSolvedForSpeedRank: Number(v) })} />
              <Field label="Easy Weight" value={draft.difficultyWeights.easy} onChange={(v) => updateGroup("difficultyWeights", "easy", v)} />
              <Field label="Medium Weight" value={draft.difficultyWeights.medium} onChange={(v) => updateGroup("difficultyWeights", "medium", v)} />
              <Field label="Hard Weight" value={draft.difficultyWeights.hard} onChange={(v) => updateGroup("difficultyWeights", "hard", v)} />
              <Field label="Easy Benchmark (min)" value={draft.defaultBenchmarksMin.easy} onChange={(v) => updateGroup("defaultBenchmarksMin", "easy", v)} />
              <Field label="Medium Benchmark (min)" value={draft.defaultBenchmarksMin.medium} onChange={(v) => updateGroup("defaultBenchmarksMin", "medium", v)} />
              <Field label="Hard Benchmark (min)" value={draft.defaultBenchmarksMin.hard} onChange={(v) => updateGroup("defaultBenchmarksMin", "hard", v)} />
            </div>
          )}

          {tab === "history" && (
            <div className="space-y-3">
              <h4 className="font-bold flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" /> Policy Versions &amp; Audit History
              </h4>
              {(historyData?.audits || []).length === 0 ? (
                <p className="opacity-65">No audit events recorded yet.</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {(historyData?.audits || []).map((a: any) => (
                    <div key={a.id} className="rounded-lg border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-2.5 flex justify-between gap-2">
                      <div>
                        <div className="font-semibold">{a.action}</div>
                        <div className="opacity-70">{a.reason || "—"}</div>
                      </div>
                      <span className="text-[10px] opacity-60 shrink-0">
                        {new Date(a.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#2D493B]/15 bg-white dark:bg-zinc-900 px-5 py-3">
          <Button
            size="sm"
            variant="outline"
            disabled={restoreMut.isPending}
            onClick={() => restoreMut.mutate()}
            className="text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Restore Defaults
          </Button>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" disabled={!sumsValid || previewMut.isPending} onClick={() => previewMut.mutate()} className="text-xs">
              Preview Impact
            </Button>
            <Button
              size="sm"
              disabled={!sumsValid || saveMut.isPending}
              onClick={() => saveMut.mutate()}
              className="bg-[#2D493B] text-[#F3EADB] hover:bg-[#2D493B]/90 text-xs"
            >
              <Save className="h-3.5 w-3.5 mr-1.5" /> Save New Version
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function WeightSection({
  title,
  total,
  obj,
  onChange,
}: {
  title: string;
  total: number;
  obj: Record<string, number>;
  onChange: (k: string, v: string) => void;
}) {
  const ok = Math.abs(total - 100) < 0.01;
  return (
    <div className="rounded-lg border border-[#2D493B]/15 bg-white dark:bg-zinc-900 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="font-bold">{title}</span>
        <span className={`font-mono font-bold ${ok ? "text-emerald-700" : "text-red-600"}`}>
          Sum: {total}% {ok ? "✓" : "(must equal 100%)"}
        </span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {Object.entries(obj || {}).map(([k, v]) => (
          <div key={k}>
            <label className="capitalize text-[10px] opacity-70 block mb-0.5">{k}</label>
            <Input type="number" min={0} max={100} value={v} onChange={(e) => onChange(k, e.target.value)} className="h-8 text-xs font-mono" />
          </div>
        ))}
      </div>
    </div>
  );
}

function Field({ label, value, onChange }: { label: string; value: number; onChange: (v: string) => void }) {
  return (
    <div>
      <label className="text-[10px] font-semibold block mb-1">{label}</label>
      <Input type="number" value={value} onChange={(e) => onChange(e.target.value)} className="h-8 text-xs font-mono" />
    </div>
  );
}
