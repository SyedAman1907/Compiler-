"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Users, Plus, Edit, ThumbsUp, ThumbsDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "sonner";

export function Community() {
  const { user } = useAuthStore();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [type, setType] = useState("QUESTION");

  const { data: discussions, isLoading } = useQuery({
    queryKey: ["discussions"],
    queryFn: async () => {
      const res = await api.get("/community/discussions");
      return res.data.data || [];
    },
    enabled: Boolean(user),
  });

  const createDiscussion = useMutation({
    mutationFn: async () => {
      const res = await api.post("/community/discussions", { title, content, type });
      return res.data.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["discussions"] });
      setTitle("");
      setContent("");
      toast.success("Discussion created");
    },
    onError: (err: any) => toast.error(err?.response?.data?.error || "Failed to create discussion"),
  });

  if (!user) return <div className="p-4">Authentication required</div>;
  if (isLoading) return <div className="p-4">Loading...</div>;

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">Community</h1>
          <p className="text-muted-foreground">Discussion forums, peer code review and study groups</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4" /> Start a Discussion
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" />
              <textarea value={content} onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setContent(e.target.value)} rows={4} placeholder="What's on your mind?" className="w-full border rounded p-2" />
              <div className="flex items-center gap-2">
                <label className="text-sm font-medium">Type</label>
                <Button variant={type === "QUESTION" ? "default" : "outline"} size="sm" onClick={() => setType("QUESTION")}>Question</Button>
                <Button variant={type === "ANNOUNCEMENT" ? "default" : "outline"} size="sm" onClick={() => setType("ANNOUNCEMENT")}>Announcement</Button>
                <Button variant={type === "CODE_REVIEW" ? "default" : "outline"} size="sm" onClick={() => setType("CODE_REVIEW")}>Code Review</Button>
                <Button variant={type === "RESOURCE" ? "default" : "outline"} size="sm" onClick={() => setType("RESOURCE")}>Resource</Button>
              </div>
            </CardContent>
            <CardFooter>
              <Button onClick={() => createDiscussion.mutate()} disabled={createDiscussion.isPending || !title || !content}>
                {createDiscussion.isPending ? "Posting..." : "Post Discussion"}
              </Button>
            </CardFooter>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Discussions</CardTitle>
            </CardHeader>
            <CardContent>
              {discussions?.length === 0 ? (
                <p className="text-sm text-muted-foreground">No discussions yet.</p>
              ) : (
                <div className="space-y-3">
                  {discussions.map((d: any) => (
                    <Card key={d.id} className="p-3 border-none bg-background hover:bg-accent/50 transition cursor-pointer">
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-xs font-medium">{d.type}</span>
                        <Badge variant="secondary" className="text-xs">{d.status}</Badge>
                      </div>
                      <div className="text-sm font-medium">{d.title}</div>
                      <p className="text-xs text-muted-foreground mt-1">{d.content?.slice(0, 120)}...</p>
                      <div className="flex items-center gap-2 mt-2 text-xs text-muted-foreground">
                        <span>{d.author?.fullName || "Anonymous"}</span>
                        <ThumbsUp className="h-3 w-3" />
                        <ThumbsDown className="h-3 w-3" />
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Study Groups</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Join or create study groups to prepare together.</p>
              <Button className="w-full" onClick={() => {}}>
                <Users className="mr-2 h-3 w-3" /> Browse Study Groups
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Peer Code Review</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Request or provide code reviews from peers.</p>
              <Button className="w-full" onClick={() => {}}>
                <Edit className="mr-2 h-3 w-3" /> Request Code Review
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Mentorship</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">Connect with mentors for guidance.</p>
              <Button className="w-full" onClick={() => {}}>
                <Users className="mr-2 h-3 w-3" /> Find a Mentor
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
