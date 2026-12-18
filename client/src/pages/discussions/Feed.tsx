"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "@/components/ui/status-badge";
import { DiscussionFeedSkeleton } from "@/components/skeletons/Skeletons";
import { DiscussionActionsMenu } from "@/components/discussions/DiscussionActionsMenu";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Search, ThumbsUp, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface Topic {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  type: string;
  status: string;
  authorId: string;
  authorType: string;
  authorRegistrationNumber: string | null;
  authorName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  viewCount: number;
  upvoteCount: number;
  answerCount: number;
  isPinned: boolean;
  isLocked: boolean;
  isHidden: boolean;
  createdAt: string;
  lastActivityAt: string;
}

interface TopicsResponse {
  topics: Topic[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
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

const TYPE_COLORS: Record<string, string> = {
  ASK_DOUBT: "bg-blue-50 text-blue-700",
  SHARE_SOLUTION: "bg-emerald-50 text-emerald-700",
  EXPLAIN_CONCEPT: "bg-indigo-50 text-indigo-700",
  DISCUSS_ALGORITHM: "bg-violet-50 text-violet-700",
  DISCUSS_ERROR: "bg-orange-50 text-orange-700",
  SHARE_TIP: "bg-amber-50 text-amber-700",
  GENERAL: "bg-muted text-muted-foreground",
};

export function DiscussionFeed() {
  const navigate = useNavigate();
  const [topics, setTopics] = useState<Topic[]>([]);
  const [meta, setMeta] = useState<{ total: number; page: number; limit: number; totalPages: number }>({ total: 0, page: 1, limit: 20, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("latest");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const abortRef = useRef<AbortController | null>(null);

  const loadTopics = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const res = await api.get("/forum/topics", {
        params: { page: 1, limit: 20, category: category || undefined, search: search || undefined, sort },
        signal: controller.signal,
      });
      const data = res.data.data as TopicsResponse;
      setTopics(data.topics);
      setMeta({ total: data.total, page: data.page, limit: data.limit, totalPages: data.totalPages });
    } catch (err: any) {
      if (err?.name === "CanceledError" || err?.code === "ERR_CANCELED") return;
      toast.error(err.response?.data?.error || "Failed to load discussions");
    } finally {
      if (abortRef.current === controller) {
        setLoading(false);
      }
    }
  }, [search, sort, category]);

  const loadCategories = useCallback(async () => {
    try {
      const res = await api.get("/forum/categories");
      setCategories(res.data.data);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadCategories();
    loadTopics();
  }, [loadCategories, loadTopics]);

  const handleSearch = (e: React.ChangeEvent<HTMLInputElement>) => {
    setSearch(e.target.value);
  };

  return (
    <PageShell title="Discussions" subtitle="Academic community forum for students and faculty">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: feed */}
        <div className="lg:col-span-8 space-y-4">
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
                <Input
                  placeholder="Search discussions, authors, reg numbers..."
                  value={search}
                  onChange={handleSearch}
                  className="pl-10 w-full"
                  onKeyDown={(e) => { if (e.key === "Enter") loadTopics(); }}
                />
              </div>
              <Button asChild variant="orange" size="sm">
                <Link to="/discussions/create">New Discussion</Link>
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Discussion filters">
              {[
                { id: "latest", label: "Latest" },
                { id: "most-upvoted", label: "Top" },
                { id: "unanswered", label: "Unanswered" },
                { id: "trending", label: "Trending" },
                { id: "faculty-verified", label: "Faculty Verified" },
              ].map((f) => {
                const active = sort === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setSort(f.id)}
                    aria-pressed={active}
                    className={cn(
                      "px-3.5 py-2 text-xs rounded-xl border transition-colors whitespace-nowrap",
                      active
                        ? "bg-[#FF6D24] text-[#241810] border-[#FF6D24] font-semibold"
                        : "bg-white text-[#4E413B] border-[#D8D2C8] hover:bg-[#E2DED3] hover:text-[#4E413B] dark:bg-card dark:text-foreground dark:border-border dark:hover:bg-secondary font-medium"
                    )}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          {loading ? (
            <DiscussionFeedSkeleton />
          ) : topics.length === 0 ? (
            <Card>
              <CardContent className="text-center py-10">
                <p className="text-sm text-muted-foreground">No discussions found.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {topics.map((t) => (
                <Card
                  key={t.id}
                  onClick={() => navigate(`/discussions/${t.id}`)}
                  className="cursor-pointer hover:border-accent transition-colors group"
                >
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className={`text-[10px] font-semibold px-2.5 py-0.5 rounded-full ${TYPE_COLORS[t.type] || TYPE_COLORS.GENERAL}`}>
                        {TYPE_LABELS[t.type] || t.type}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {t.isPinned && <StatusBadge label="Pinned" variant="accent" />}
                        <DiscussionActionsMenu
                          topicId={t.id}
                          topicTitle={t.title}
                          authorId={(t as any).authorId || ""}
                          onDeleted={() => setTopics((prev) => prev.filter((item) => item.id !== t.id))}
                        />
                      </div>
                    </div>
                    <h3 className="font-semibold text-foreground leading-snug mb-1 group-hover:text-accent transition-colors">
                      {t.title}
                    </h3>
                    <p className="text-xs text-muted-foreground line-clamp-2 mb-3">{t.excerpt}</p>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">
                        {t.authorName || "Verified Member"}
                        {t.authorRegistrationNumber ? ` (${t.authorRegistrationNumber})` : ""}
                      </span>
                      <StatusBadge label={t.authorType} />
                      {t.categoryName && <span>{t.categoryName}</span>}
                      <span>{new Date(t.createdAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}</span>
                      <span className="ml-auto flex items-center gap-3">
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            const prev = topics;
                            setTopics((curr) =>
                              curr.map((item) =>
                                item.id === t.id ? { ...item, upvoteCount: item.upvoteCount + 1 } : item
                              )
                            );
                            try {
                              const res = await api.post(`/forum/topics/${t.id}/upvote`, {});
                              const d = res.data?.data;
                              if (d && typeof d.upvoteCount === "number") {
                                setTopics((curr) =>
                                  curr.map((item) =>
                                    item.id === t.id ? { ...item, upvoteCount: d.upvoteCount } : item
                                  )
                                );
                              }
                            } catch {
                              setTopics(prev);
                              toast.error("Could not update like");
                            }
                          }}
                          className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-muted hover:text-accent transition-colors"
                          aria-label="Upvote topic"
                        >
                          <ThumbsUp className="h-3.5 w-3.5" />
                          {t.upvoteCount}
                        </button>
                        <span className="flex items-center gap-1">
                          <MessageCircle className="h-3.5 w-3.5" />
                          {t.answerCount}
                        </span>
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>

        {/* Right: categories + create */}
        <div className="lg:col-span-4 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold text-dark-espresso">Categories</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Button variant="outline" size="sm" onClick={() => setCategory("")} className={`w-full text-left ${!category ? "bg-accent text-dark-espresso" : ""}`}>All Categories</Button>
              {categories.map((c) => (
                <Button key={c.id} variant="outline" size="sm" onClick={() => setCategory(c.id)} className={`w-full text-left ${category === c.id ? "bg-accent text-dark-espresso" : ""}`}>
                  {c.name}
                </Button>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold text-dark-espresso">Create Discussion</CardTitle>
              <CardDescription>Share a doubt, solution, or concept with the community.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button className="w-full bg-dark-espresso text-white" asChild>
                <a href="/discussions/create">Create New Discussion</a>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
