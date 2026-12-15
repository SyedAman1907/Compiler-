"use client";

import { PageShell } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Loader2, Mail, FileText, Clock } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

export function StudentFeedback() {
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<any[]>([]);
  const [formData, setFormData] = useState({ rating: 5, comments: "" });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api.get("/student/feedback")
      .then((res) => setFeedback(res.data.data || []))
      .catch(() => setFeedback([]))
      .finally(() => setLoading(false));
  }, []);

  async function submitFeedback(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post("/student/feedback", formData);
      toast.success("Feedback submitted successfully");
      setFormData({ rating: 5, comments: "" });
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Failed to submit feedback");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <PageShell title="Feedback" subtitle="Submit feedback for your laboratory sessions">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="text-sm font-medium">Submit Feedback</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitFeedback} className="space-y-4">
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">Overall Rating</label>
                <div className="flex gap-1">
                  {[1, 2, 3, 4, 5].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setFormData({ ...formData, rating: r })}
                      className={cn(
                        "w-8 h-8 rounded border flex items-center justify-center text-sm font-medium transition-colors",
                        formData.rating >= r
                          ? "bg-dark-espresso text-white border-dark-espresso"
                          : "border-border text-secondary-foreground hover:bg-accent"
                      )}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-2">
                <label className="text-xs font-medium text-muted-foreground">Comments</label>
                <textarea
                  value={formData.comments}
                  onChange={(e) => setFormData({ ...formData, comments: e.target.value })}
                  className="w-full rounded border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-ring"
                  rows={4}
                  placeholder="Share your feedback about the lab session..."
                ></textarea>
              </div>
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? <Loader2 className="mr-2 h-4 w-4" /> : ""} Submit Feedback
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-medium">Feedback History</CardTitle>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-20">
                <Loader2 className="h-6 w-6 animate-spin" />
              </div>
            ) : feedback.length === 0 ? (
              <div className="text-center py-20 text-muted-foreground text-sm">
                No feedback submitted yet.
              </div>
            ) : (
              <div className="space-y-3">
                {feedback.map((f) => (
                  <div key={f.id} className="p-3 rounded border border-border">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="text-sm font-medium">{f.subject || "General Feedback"}</div>
                        <div className="text-xs text-muted-foreground">{f.createdAt || ""}</div>
                      </div>
                      <div className="text-xs font-medium">{f.rating || 0}/5</div>
                    </div>
                    {f.comments && <p className="mt-1 text-xs text-secondary-foreground">{f.comments}</p>}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}

function cn(...classes: (string | boolean | undefined | null)[]): string {
  return classes.filter(Boolean).join(" ");
}
