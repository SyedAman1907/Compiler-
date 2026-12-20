"use client";

import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Loader2, RefreshCw } from "lucide-react";

interface VivaConfig {
  id: string;
  labScheduleId: string;
  questionId: string;
  enabled: boolean;
  questionCount: number;
  durationMinutes: number;
  difficulty: string;
  maxMarks: number;
  passingScore: number;
  autoApprove: boolean;
  allowFollowUp: boolean;
  availableFrom?: string | null;
  availableTo?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  question: {
    id: string;
    title: string;
    slug: string;
    difficulty: string;
    marks: number;
  };
  _count: {
    sessions: number;
  };
}

export function VivaConfigPage() {
  const [labScheduleId, setLabScheduleId] = useState("");
  const [configs, setConfigs] = useState<VivaConfig[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const [questionId, setQuestionId] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [questionCount, setQuestionCount] = useState(5);
  const [durationMinutes, setDurationMinutes] = useState(5);
  const [difficulty, setDifficulty] = useState("adaptive");
  const [maxMarks, setMaxMarks] = useState(10);
  const [passingScore, setPassingScore] = useState(4);
  const [autoApprove, setAutoApprove] = useState(false);
  const [allowFollowUp, setAllowFollowUp] = useState(false);

  const loadConfigs = useCallback(async () => {
    if (!labScheduleId) return;
    setLoading(true);
    try {
      const res = await api.get(
        `/viva/configurations?labScheduleId=${encodeURIComponent(labScheduleId)}`
      );
      setConfigs(res.data?.data || []);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to load viva configurations");
    } finally {
      setLoading(false);
    }
  }, [labScheduleId]);

  useEffect(() => {
    void loadConfigs();
  }, [loadConfigs]);

  const handleSaveConfig = async () => {
    if (!labScheduleId || !questionId) {
      toast.error("Lab schedule and question are required");
      return;
    }
    setSaving(true);
    try {
      await api.post("/viva/configurations", {
        labScheduleId,
        questionId,
        enabled,
        questionCount,
        durationMinutes,
        difficulty,
        maxMarks,
        passingScore,
        autoApprove,
        allowFollowUp,
      });
      toast.success("Viva configuration saved");
      setEnabled(false);
      await loadConfigs();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to save viva configuration");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (config: VivaConfig) => {
    try {
      await api.post("/viva/configurations", {
        labScheduleId: config.labScheduleId,
        questionId: config.questionId,
        enabled: !config.enabled,
        questionCount: config.questionCount,
        durationMinutes: config.durationMinutes,
        difficulty: config.difficulty,
        maxMarks: config.maxMarks,
        passingScore: config.passingScore,
        autoApprove: config.autoApprove,
        allowFollowUp: config.allowFollowUp,
      });
      toast.success(
        `Viva ${!config.enabled ? "enabled" : "disabled"} for ${config.question.title}`
      );
      await loadConfigs();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to update viva configuration");
    }
  };

  if (!labScheduleId) {
    return (
      <PageShell title="Smart Viva Configuration" subtitle="Configure viva voce for lab programs">
        <Card>
          <CardContent className="p-8 text-center">
            <h2 className="text-lg font-medium mb-2">Select a Lab Schedule</h2>
            <p className="text-muted-foreground mb-4">
              Enter a lab schedule ID to configure viva settings for its programs.
            </p>
            <Input
              placeholder="Lab Schedule ID"
              value={labScheduleId}
              onChange={(e) => setLabScheduleId(e.target.value)}
              className="w-96 mx-auto"
            />
          </CardContent>
        </Card>
      </PageShell>
    );
  }

  return (
    <PageShell title="Smart Viva Configuration" subtitle="Configure viva voce for lab programs">
      <div className="grid gap-6">
        <Card className="col-span-lg-3">
          <CardHeader>
            <CardTitle className="text-sm">Lab Schedule</CardTitle>
          </CardHeader>
          <CardContent>
            <Input
              placeholder="Lab Schedule ID"
              value={labScheduleId}
              onChange={(e) => setLabScheduleId(e.target.value)}
              className="mb-4"
            />
            <p className="text-xs text-muted-foreground">
              Viva settings apply to the programs within this lab schedule.
            </p>
          </CardContent>
        </Card>

        <Card className="col-span-lg-3">
          <CardHeader>
            <CardTitle className="text-sm">Add / Update Configuration</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <Label>Question ID</Label>
              <Input
                placeholder="Question ID"
                value={questionId}
                onChange={(e) => setQuestionId(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                />
                Enabled
              </Label>
            </div>
            <div className="space-y-2">
              <Label>Question Count</Label>
              <Input
                type="number"
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value) || 5)}
                min={1}
                max={20}
              />
            </div>
            <div className="space-y-2">
              <Label>Duration (minutes)</Label>
              <Input
                type="number"
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value) || 5)}
                min={1}
                max={120}
              />
            </div>
            <div className="space-y-2">
              <Label>Difficulty</Label>
              <Select value={difficulty} onValueChange={setDifficulty}>
                <SelectTrigger className="w-[120px]">
                  <SelectValue placeholder="Select" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="adaptive">Adaptive</SelectItem>
                  <SelectItem value="EASY">Easy</SelectItem>
                  <SelectItem value="MEDIUM">Medium</SelectItem>
                  <SelectItem value="HARD">Hard</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Max Marks</Label>
              <Input
                type="number"
                value={maxMarks}
                onChange={(e) => setMaxMarks(Number(e.target.value) || 10)}
                min={1}
              />
            </div>
            <div className="space-y-2">
              <Label>Passing Score</Label>
              <Input
                type="number"
                value={passingScore}
                onChange={(e) => setPassingScore(Number(e.target.value) || 4)}
                min={0}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  onChange={(e) => setAutoApprove(e.target.checked)}
                />
                Auto Approve
              </Label>
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={allowFollowUp}
                  onChange={(e) => setAllowFollowUp(e.target.checked)}
                />
                Allow Follow-up
              </Label>
            </div>
            <Button
              onClick={handleSaveConfig}
              disabled={saving || !questionId}
              className="w-full bg-dark-espresso text-white disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <PlusIcon /> Save Configuration
                </>
              )}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Viva Configurations</CardTitle>
            <div className="flex items-center gap-2">
              <Button size="sm" onClick={() => void loadConfigs()}>
                <RefreshCw className="h-3 w-3 mr-1" /> Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-10">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : configs.length === 0 ? (
              <p className="text-muted-foreground text-sm text-center py-10">
                No viva configurations found for this lab schedule.
              </p>
            ) : (
              <div className="-mx-4 overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Question</TableHead>
                      <TableHead className="text-center">Enabled</TableHead>
                      <TableHead className="text-center">Q Count</TableHead>
                      <TableHead className="text-center">Duration</TableHead>
                      <TableHead className="text-center">Max Marks</TableHead>
                      <TableHead className="text-center">Passing</TableHead>
                      <TableHead className="text-right">Sessions</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {configs.map((c) => (
                      <TableRow key={c.id}>
                        <TableCell className="font-medium text-xs">
                          {c.question.title}
                          <p className="text-[10px] text-muted-foreground">
                            {c.question.slug} • {c.question.difficulty}
                          </p>
                        </TableCell>
                        <TableCell className="text-center">
                          <span
                            className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold ${
                              c.enabled
                                ? "bg-green/10 text-green-700 border border-green/20"
                                : "bg-muted/50 text-muted-foreground border border-muted/30"
                            }`}
                          >
                            {c.enabled ? "ON" : "OFF"}
                          </span>
                        </TableCell>
                        <TableCell className="text-center text-xs">{c.questionCount}</TableCell>
                        <TableCell className="text-center text-xs">{c.durationMinutes}m</TableCell>
                        <TableCell className="text-center text-xs">{c.maxMarks}</TableCell>
                        <TableCell className="text-center text-xs">{c.passingScore}</TableCell>
                        <TableCell className="text-right text-xs">{c._count.sessions}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void handleToggleEnabled(c)}
                          >
                            {c.enabled ? "Disable" : "Enable"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}

function PlusIcon() {
  return (
    <svg
      className="h-3 w-3"
      fill="none"
      stroke="currentColor"
      viewBox="0 0 24 24"
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        d="M12 4v16m8-8H4"
      />
    </svg>
  );
}
