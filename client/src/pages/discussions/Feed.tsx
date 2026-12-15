"use client";

import { useState, useEffect, useCallback } from "react";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { Search, Menu, ChevronRight, ThumbsUp, MessageCircle, Bookmark, Clock, TrendingUp, AlertTriangle } from "lucide-react";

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
  const [topics, setTopics] = useState<Topic[]>([]);
  const [meta, setMeta] = useState<{ total: number; page: number; limit: number; totalPages: number }>({ total: 0, page: 1, limit: 20, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("latest");
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);

  const loadTopics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get("/forum/topics", {
        params: { page: 1, limit: 20, category: category || undefined, search: search || undefined, sort },
      });
      const data = res.data.data as TopicsResponse;
      setTopics(data.topics);
      setMeta({ total: data.total, page: data.page, limit: data.limit, totalPages: data.totalPages });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to load discussions");
    } finally {
      setLoading(false);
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
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex w-full lg:w-auto">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search discussions, authors, tags..."
                value={search}
                onChange={handleSearch}
                className="pl-10 w-full lg:w-96"
                onKeyDown={(e) => { if (e.key === "Enter") loadTopics(); }}
              />
            </div>
            <div className="flex items-center gap-2 w-full lg:w-auto">
              <Button size="sm" onClick={() => setSort("latest")} className={`px-3 ${sort === "latest" ? "bg-accent text-dark-espresso" : "bg-background border"}`}>Latest</Button>
              <Button size="sm" onClick={() => setSort("most-upvoted")} className={`px-3 ${sort === "most-upvoted" ? "bg-accent text-dark-espresso" : "bg-background border"}`}>Top</Button>
              <Button size="sm" onClick={() => setSort("unanswered")} className={`px-3 ${sort === "unanswered" ? "bg-accent text-dark-espresso" : "bg-background border"}`}>Unanswered</Button>
              <Button asChild size="sm" className="bg-dark-espresso text-white">
                <a href="/discussions/create">New Discussion</a>
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="h-64 flex items-center justify-center">
              <AlertTriangle className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : topics.length === 0 ? (
            <Card>
              <CardContent className="text-center py-10">
                <p className="text-sm text-muted-foreground">No discussions found.</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {topics.map((t) => (
                <Card key={t.id} onClick={() => {}} className="cursor-pointer hover:border-accent transition-colors group">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className={`text-[10px] font-semibold px-2 py-0.5 rounded ${TYPE_COLORS[t.type]}`}>{TYPE_LABELS[t.type]}</span>
                      {t.isPinned && <span className="text-[10px] font-semibold bg-secondary text-dark-espresso px-2 py-0.5 rounded">Pinned</span>}
                    </div>
                    <h3 className="font-semibold text-dark-espresso leading-snug mb-1 group-hover:text-dark-espresso/80">{t.title}</h3>
                    <p className="text-xs text-muted-foreground line-clamp-2 mb-3">{t.excerpt}</p>
                    <div className="flex items-center gap-4 text-xs">
                      <span className="text-muted-foreground">{t.authorName || "Anonymous"}{t.authorRegistrationNumber ? ` | ${t.authorRegistrationNumber}` : ""}</span>
                      <span className="text-muted-foreground">{t.authorType}</span>
                      {t.categoryName && <span className="text-muted-foreground">{t.categoryName}</span>}
                      <span className="ml-auto flex items-center gap-1">
                        <ThumbsUp className="h-3 w-3 text-muted-foreground group-hover:text-dark-espresso" />
                        <span className="text-muted-foreground group-hover:text-dark-espresso">{t.upvoteCount}</span>
                      </span>
                      <span className="flex items-center gap-1">
                        <MessageCircle className="h-3 w-3 text-muted-foreground group-hover:text-dark-espresso" />
                        <span className="text-muted-foreground group-hover:text-dark-espresso">{t.answerCount}</span>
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
