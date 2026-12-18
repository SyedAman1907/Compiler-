"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/services/api";
import { DiscussionActionsMenu } from "@/components/discussions/DiscussionActionsMenu";
import { toast } from "@/components/ui/sonner";
import { ThumbsUp, Bookmark, CheckCircle2, ShieldCheck, Clock, User, MessageCircle, Loader2 } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

const answerSchema = z.object({
  content: z.string().min(5, "Answer must be at least 5 characters"),
});

interface TopicDetail {
  id: string;
  title: string;
  content: string;
  excerpt: string | null;
  type: string;
  status: string;
  authorId: string;
  authorType: string;
  authorRegistrationNumber: string | null;
  authorName: string | null;
  programmingLanguage: string | null;
  timeComplexity: string | null;
  spaceComplexity: string | null;
  isPinned: boolean;
  isLocked: boolean;
  viewCount: number;
  upvoteCount: number;
  answerCount: number;
  categoryName: string | null;
  tags: Array<{ id: string; name: string }>;
  createdAt: string;
  myUpvote: boolean;
  myBookmark: boolean;
  acceptedAnswerId: string | null;
}

interface Answer {
  id: string;
  content: string;
  authorId: string;
  authorType: string;
  authorRegistrationNumber: string | null;
  authorName: string | null;
  isAccepted: boolean;
  isVerified: boolean;
  verifiedByName: string | null;
  upvoteCount: number;
  myUpvote: boolean;
  createdAt: string;
}

const TYPE_LABELS: Record<string, string> = {
  ASK_DOUBT: "Ask a Doubt",
  SHARE_SOLUTION: "Share a Solution",
  EXPLAIN_CONCEPT: "Explain a Concept",
  DISCUSS_ALGORITHM: "Discuss an Algorithm",
  DISCUSS_ERROR: "Discuss an Error",
  SHARE_TIP: "Share a Tip",
  GENERAL: "General",
};

export function DiscussionDetails() {
  const { topicId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [topic, setTopic] = useState<TopicDetail | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [loading, setLoading] = useState(true);
  const [submittingAnswer, setSubmittingAnswer] = useState(false);
  const [upvoting, setUpvoting] = useState<Set<string>>(new Set());
  const form = useForm<{ content: string }>({
    resolver: zodResolver(answerSchema),
    defaultValues: { content: "" },
  });

  const loadTopic = useCallback(async () => {
    if (!topicId) return;
    setLoading(true);
    try {
      const res = await api.get(`/forum/topics/${topicId}`);
      const data = res.data.data;
      setTopic(data.topic);
      setAnswers(data.answers);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to load discussion");
    } finally {
      setLoading(false);
    }
  }, [topicId]);

  useEffect(() => {
    loadTopic();
  }, [loadTopic]);

  async function upvoteTarget(targetType: "TOPIC" | "ANSWER", targetId: string) {
    if (upvoting.has(targetId)) return;
    setUpvoting((prev) => new Set([...prev, targetId]));

    // Optimistic update with rollback
    const prevTopic = topic;
    const prevAnswers = answers;
    if (targetType === "TOPIC" && topic) {
      const nextVoted = !topic.myUpvote;
      setTopic({
        ...topic,
        myUpvote: nextVoted,
        upvoteCount: Math.max(0, topic.upvoteCount + (nextVoted ? 1 : -1)),
      });
    } else if (targetType === "ANSWER") {
      setAnswers((curr) =>
        curr.map((a) =>
          a.id === targetId
            ? {
                ...a,
                myUpvote: !a.myUpvote,
                upvoteCount: Math.max(0, a.upvoteCount + (!a.myUpvote ? 1 : -1)),
              }
            : a
        )
      );
    }

    try {
      const res = await api.post(`/forum/${targetType.toLowerCase()}s/${targetId}/upvote`, {});
      const d = res.data?.data;
      if (d && typeof d.upvoteCount === "number") {
        if (targetType === "TOPIC") {
          setTopic((curr) => (curr ? { ...curr, myUpvote: Boolean(d.voted), upvoteCount: d.upvoteCount } : curr));
        } else {
          setAnswers((curr) =>
            curr.map((a) => (a.id === targetId ? { ...a, myUpvote: Boolean(d.voted), upvoteCount: d.upvoteCount } : a))
          );
        }
      }
    } catch (err: any) {
      setTopic(prevTopic);
      setAnswers(prevAnswers);
      toast.error(err.response?.data?.error || "Upvote failed");
    } finally {
      setUpvoting((prev) => {
        const n = new Set(prev);
        n.delete(targetId);
        return n;
      });
    }
  }

  async function toggleBookmark() {
    if (!topicId || !topic) return;
    const prev = topic;
    setTopic({ ...topic, myBookmark: !topic.myBookmark });
    try {
      const res = await api.post(`/forum/topics/${topicId}/bookmark`, {});
      const d = res.data?.data;
      if (d) setTopic((curr) => (curr ? { ...curr, myBookmark: Boolean(d.bookmarked) } : curr));
    } catch (err: any) {
      setTopic(prev);
      toast.error(err.response?.data?.error || "Bookmark failed");
    }
  }

  async function acceptAnswer(answerId: string) {
    try {
      await api.post(`/forum/answers/${answerId}/accept`, {});
      await loadTopic();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to accept answer");
    }
  }

  const onSubmit = async (values: { content: string }) => {
    if (!topicId) return;
    setSubmittingAnswer(true);
    try {
      await api.post(`/forum/topics/${topicId}/answers`, values);
      form.reset();
      await loadTopic();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to post answer");
    } finally {
      setSubmittingAnswer(false);
    }
  };

  if (loading || !topic) {
    return (
      <PageShell title="Discussion" subtitle="Community discussion">
        <div className="flex items-center justify-center h-64">
          <Clock className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      </PageShell>
    );
  }

  const isAuthor = topic.authorId === user?.id;
  const currentUserRole = user?.role;

  return (
    <PageShell title={topic.title} subtitle={`${TYPE_LABELS[topic.type] || topic.type} • ${topic.authorName || "Verified Member"}`}>
      {/* Topic */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded bg-secondary text-dark-espresso`}>{TYPE_LABELS[topic.type]}</span>
            {topic.isPinned && <span className="text-[10px] font-semibold bg-accent text-dark-espresso px-2 py-0.5 rounded">Pinned</span>}
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => upvoteTarget("TOPIC", topic.id)} disabled={upvoting.has(topic.id)} className={`flex items-center gap-1 ${topic.myUpvote ? "bg-accent text-dark-espresso" : ""}`}>
              <ThumbsUp className="h-3 w-3" /> {topic.upvoteCount}
            </Button>
            <Button size="sm" onClick={toggleBookmark} className={`flex items-center gap-1 ${topic.myBookmark ? "bg-accent text-dark-espresso" : ""}`}>
              <Bookmark className="h-3 w-3" />
            </Button>
            <DiscussionActionsMenu
              topicId={topic.id}
              topicTitle={topic.title}
              authorId={topic.authorId}
              onDeleted={() => navigate("/discussions")}
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="prose prose-sm text-muted-foreground max-w-none">{topic.content}</div>
          {topic.programmingLanguage && (
            <div className="px-3 py-2 rounded border border-border bg-background text-xs">
              <span className="font-semibold">Language:</span> {topic.programmingLanguage}
              {topic.timeComplexity && ` • Time: ${topic.timeComplexity}`}
              {topic.spaceComplexity && ` • Space: ${topic.spaceComplexity}`}
            </div>
          )}
          <div className="flex items-center gap-3 pt-2 text-xs text-muted-foreground border-t">
            <div className="flex items-center gap-1">
              <User className="h-3 w-3" />
              <span className="font-medium text-foreground">{topic.authorName || "Verified Member"}</span>
              {topic.authorRegistrationNumber && <span className="text-muted-foreground">| {topic.authorRegistrationNumber}</span>}
              <span className="text-muted-foreground capitalize">{topic.authorType}</span>
            </div>
            <span className="text-muted-foreground">{new Date(topic.createdAt).toLocaleString()}</span>
          </div>
        </CardContent>
      </Card>

      {/* Answers */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-dark-espresso">Answers ({answers.length})</h2>
          {isAuthor && currentUserRole === "STUDENT" && (
            <Button size="sm" variant="outline" onClick={() => navigate("/discussions/" + topicId)}>Refresh</Button>
          )}
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold text-dark-espresso">Add an Answer</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-3">
              <Textarea id="content" placeholder="Share your explanation or approach..." rows={4} {...form.register("content")} />
              {form.formState.errors.content && <p className="text-xs text-destructive">{form.formState.errors.content.message}</p>}
              <Button type="submit" disabled={submittingAnswer} className="bg-dark-espresso text-white">
                {submittingAnswer ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Post Answer
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-3">
          {answers.map((a) => (
            <Card key={a.id} className="border border-border">
              <CardContent className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1 text-xs">
                    <span className="font-medium text-foreground">{a.authorName || "Verified Member"}</span>
                    {a.authorRegistrationNumber && <span className="text-muted-foreground">| {a.authorRegistrationNumber}</span>}
                    <span className="text-muted-foreground capitalize">{a.authorType}</span>
                    {a.isAccepted && <span className="bg-emerald-50 text-emerald-700 text-[10px] font-semibold px-2 py-0.5 rounded ml-2">Accepted</span>}
                    {a.isVerified && <span className="bg-blue-50 text-blue-700 text-[10px] font-semibold px-2 py-0.5 rounded ml-2">Faculty Verified</span>}
                    {a.verifiedByName && <span className="text-[10px] text-muted-foreground ml-2">by {a.verifiedByName}</span>}
                  </div>
                  <div className="flex items-center gap-1">
                    <Button size="sm" onClick={() => upvoteTarget("ANSWER", a.id)} disabled={upvoting.has(a.id)} className={`flex items-center gap-1 ${a.myUpvote ? "bg-accent text-dark-espresso" : ""}`}>
                      <ThumbsUp className="h-3 w-3" /> {a.upvoteCount}
                    </Button>
                  </div>
                </div>
                <div className="prose prose-sm text-muted-foreground max-w-none mb-2">{a.content}</div>
                <div className="flex items-center gap-3 text-[10px] text-muted-foreground border-t pt-2">
                  <span>{new Date(a.createdAt).toLocaleString()}</span>
                </div>
              </CardContent>
            </Card>
          ))}
          {answers.length === 0 && (
            <div className="text-center py-8">
              <p className="text-xs text-muted-foreground">No answers yet. Be the first to respond!</p>
            </div>
          )}
        </div>
      </div>
    </PageShell>
  );
}
