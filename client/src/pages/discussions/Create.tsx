"use client";

import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";
import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Loader2 } from "lucide-react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import * as z from "zod";

const schema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters").max(200),
  content: z.string().min(10, "Content must be at least 10 characters"),
  type: z.enum(["ASK_DOUBT", "SHARE_SOLUTION", "EXPLAIN_CONCEPT", "DISCUSS_ALGORITHM", "DISCUSS_ERROR", "SHARE_TIP", "GENERAL"]),
  categoryId: z.string().optional(),
  programmingLanguage: z.string().optional(),
  timeComplexity: z.string().optional(),
  spaceComplexity: z.string().optional(),
  tags: z.string().optional(),
});

const TYPE_OPTIONS: { value: string; label: string }[] = [
  { value: "ASK_DOUBT", label: "Ask a Doubt" },
  { value: "SHARE_SOLUTION", label: "Share a Solution" },
  { value: "EXPLAIN_CONCEPT", label: "Explain a Concept" },
  { value: "DISCUSS_ALGORITHM", label: "Discuss an Algorithm" },
  { value: "DISCUSS_ERROR", label: "Discuss an Error/Bug" },
  { value: "SHARE_TIP", label: "Share a Tip" },
  { value: "GENERAL", label: "General Discussion" },
];

export function CreateDiscussion() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { title: "", content: "", type: "GENERAL", categoryId: "", programmingLanguage: "", timeComplexity: "", spaceComplexity: "", tags: "" },
  });

  useEffect(() => {
    fetchCategories();
  }, []);

  async function fetchCategories() {
    try {
      const res = await api.get("/forum/categories");
      setCategories(res.data.data);
    } catch {
      // ignore
    }
  }

  async function onSubmit(values: z.infer<typeof schema>) {
    setLoading(true);
    try {
      const tags = values.tags ? values.tags.split(",").map((t) => t.trim()).filter(Boolean) : [];
      const res = await api.post("/forum/topics", {
        title: values.title,
        content: values.content,
        type: values.type,
        categoryId: values.categoryId || undefined,
        programmingLanguage: values.programmingLanguage || undefined,
        timeComplexity: values.timeComplexity || undefined,
        spaceComplexity: values.spaceComplexity || undefined,
        tags,
      });
      toast.success("Discussion published");
      navigate(`/discussions/${res.data.data.id}`, { replace: true });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to publish discussion");
    } finally {
      setLoading(false);
    }
  }

  return (
    <PageShell title="Create Discussion" subtitle="Share a doubt, solution, or concept with the academic community">
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-dark-espresso">New Discussion</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5">
            <div className="space-y-2">
              <Label htmlFor="title">Discussion Title</Label>
              <Input id="title" placeholder="e.g. Two Sum: Brute Force vs HashMap" {...form.register("title")} />
              {form.formState.errors.title && <p className="text-xs text-destructive">{form.formState.errors.title.message}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="content">Content</Label>
              <Textarea id="content" placeholder="Write your question, solution approach, or concept explanation..." rows={8} {...form.register("content")} />
              {form.formState.errors.content && <p className="text-xs text-destructive">{form.formState.errors.content.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="type">Discussion Type</Label>
                <select id="type" {...form.register("type")} className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2">
                  {TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
                {form.formState.errors.type && <p className="text-xs text-destructive">{form.formState.errors.type.message}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="categoryId">Category</Label>
                <select id="categoryId" {...form.register("categoryId")} className="w-full rounded border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2">
                  <option value="">None</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="space-y-2">
                <Label htmlFor="programmingLanguage">Programming Language</Label>
                <Input id="programmingLanguage" placeholder="e.g. Python" {...form.register("programmingLanguage")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="timeComplexity">Time Complexity</Label>
                <Input id="timeComplexity" placeholder="e.g. O(n)" {...form.register("timeComplexity")} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="spaceComplexity">Space Complexity</Label>
                <Input id="spaceComplexity" placeholder="e.g. O(n)" {...form.register("spaceComplexity")} />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="tags">Tags (comma-separated)</Label>
              <Input id="tags" placeholder="e.g. arrays, hashmap, two-sum" {...form.register("tags")} />
              <p className="text-xs text-muted-foreground">Separate multiple tags with commas.</p>
            </div>

            <Button type="submit" className="w-full bg-dark-espresso text-white hover:bg-dark-espresso/90" disabled={loading}>
              {loading ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Publish Discussion
            </Button>
          </form>
        </CardContent>
      </Card>
    </PageShell>
  );
}
