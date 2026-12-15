"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Loader2, Settings as SettingsIcon } from "lucide-react";

export function Settings() {
  const { data, isLoading } = useQuery({
    queryKey: ["admin-settings"],
    queryFn: async () => {
      const res = await api.get("/admin/settings");
      return res.data.data || [];
    },
  });
  const queryClient = useQueryClient();

  const [editing, setEditing] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");

  const updateMutation = useMutation({
    mutationFn: async ({ key, value }: { key: string; value: any }) => {
      const res = await api.put(`/admin/settings/${key}`, { value });
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["admin-settings"] });
      toast.success("Setting updated");
      setEditing(null);
    },
    onError: (e: any) => toast.error(e.response?.data?.error || "Failed"),
  });

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Platform Settings</h2>
          <p className="text-sm text-muted-foreground">Configure platform settings.</p>
        </div>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Settings</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {data.map((s: any) => (
              <div key={s.key} className="flex items-center justify-between p-3 rounded-lg border border-border bg-muted/50">
                <div>
                  <p className="font-medium">{s.key}</p>
                  <p className="text-xs text-muted-foreground">{s.description || ""}</p>
                </div>
                <div className="flex items-center gap-3">
                  {editing === s.key ? (
                    <div className="flex items-center gap-2">
                      <Input value={editValue} onChange={(e) => setEditValue(e.target.value)} className="w-48" />
                      <Button size="sm" onClick={() => {
                        updateMutation.mutate({ key: s.key, value: editValue });
                      }}>Save</Button>
                      <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
                    </div>
                  ) : (
                    <Button size="sm" onClick={() => { setEditing(s.key); setEditValue(String(s.value || "")); }}>Edit</Button>
                  )}
                </div>
              </div>
            ))}
            {data.length === 0 && <p className="text-center py-8 text-muted-foreground">No settings configured.</p>}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
