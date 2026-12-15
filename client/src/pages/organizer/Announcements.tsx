"use client";

import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Plus, Mail } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

const schema = z.object({
  title: z.string().min(3),
  content: z.string().min(5),
});

export function Announcements() {
  const { contestId } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["announcements", contestId],
    queryFn: async () => {
      const res = await api.get(`/contests/${contestId}/announcements`);
      return res.data.data || [];
    },
    enabled: !!contestId,
  });
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { title: "", content: "" },
  });

  async function addAnnouncement(v: z.infer<typeof schema>) {
    try {
      await api.post(`/contests/${contestId}/announcements`, v);
      toast.success("Announcement posted");
      form.reset();
    } catch (e: any) {
      toast.error(e.response?.data?.error || "Failed");
    }
  }

  if (isLoading) return <div className="flex min-h-[400px] items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;

  return (
    <div className="p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold">Announcements</h2>
          <p className="text-sm text-muted-foreground">Post announcements for participants.</p>
        </div>
      </div>
      <div className="grid md:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle>New Announcement</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={form.handleSubmit(addAnnouncement)} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="title">Title</Label>
                <Input id="title" {...form.register("title")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="content">Content</Label>
                <Input id="content" {...form.register("content")} />
              </div>
              <Button type="submit" className="w-full"><Plus className="mr-2 h-4 w-4" /> Post</Button>
            </form>
          </CardContent>
        </Card>
        <Card className="flex-1">
          <CardHeader>
            <CardTitle>Announcements</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {data.map((a: any) => (
                <div key={a.id} className="p-3 rounded-lg border border-border bg-muted/50">
                  <div className="flex justify-between items-start mb-1">
                    <h4 className="font-semibold">{a.title}</h4>
                    <span className="text-xs text-muted-foreground">{new Date(a.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{a.content}</p>
                </div>
              ))}
              {data.length === 0 && <p className="text-center py-8 text-muted-foreground">No announcements yet.</p>}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
