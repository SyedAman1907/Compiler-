import React, { useState } from "react";
import { Flag, MoreVertical, Trash2, X } from "lucide-react";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { toast } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";

interface DiscussionActionsMenuProps {
  topicId: string;
  topicTitle: string;
  authorId: string;
  onDeleted?: () => void;
}

export const DiscussionActionsMenu: React.FC<DiscussionActionsMenuProps> = ({
  topicId,
  topicTitle,
  authorId,
  onDeleted,
}) => {
  const { user } = useAuthStore();
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const isOwner = user?.id === authorId;
  const isModerator = user?.role === "FACULTY" || user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const canDelete = isOwner || isModerator;
  const requireReason = !isOwner && isModerator;

  async function handleConfirmDelete() {
    if (requireReason && !reason.trim()) {
      toast.error("Please provide a moderation reason");
      return;
    }
    setBusy(true);
    try {
      await api.delete(`/forum/topics/${topicId}`, { data: { reason: reason.trim() } });
      toast.success("Discussion deleted");
      setDeleteOpen(false);
      onDeleted?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || err?.response?.data?.error || "Failed to delete discussion");
    } finally {
      setBusy(false);
    }
  }

  async function handleReport() {
    if (!reason.trim()) {
      toast.error("Please describe why you are reporting this discussion");
      return;
    }
    setBusy(true);
    try {
      await api.post(`/forum/topics/${topicId}/report`, { reason: reason.trim() });
      toast.success("Discussion reported for moderation review");
      setReportOpen(false);
      setReason("");
    } catch (err: any) {
      toast.error(err?.response?.data?.message || "Failed to report discussion");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="relative" onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setMenuOpen((o) => !o)}
        className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
        aria-label="Discussion actions"
      >
        <MoreVertical className="h-4 w-4" />
      </button>

      {menuOpen && (
        <div className="absolute right-0 top-7 z-30 w-44 rounded-md border border-border bg-card py-1 text-xs shadow-lg">
          {canDelete && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setReason("");
                setDeleteOpen(true);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-destructive hover:bg-secondary"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Discussion
            </button>
          )}
          {!isOwner && (
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setReason("");
                setReportOpen(true);
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-secondary"
            >
              <Flag className="h-3.5 w-3.5 text-accent" />
              Report Post
            </button>
          )}
        </div>
      )}

      {deleteOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg border border-border bg-card p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Delete Discussion</h3>
              <button type="button" onClick={() => setDeleteOpen(false)} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-muted-foreground">
              Are you sure you want to delete <strong className="text-foreground">"{topicTitle}"</strong>? It will be removed from the discussion feed, search, and bookmarks.
            </p>
            {requireReason && (
              <div className="space-y-1">
                <label className="block text-xs font-medium">Moderation Reason (required)</label>
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Explain why this discussion is being removed..."
                  className="w-full rounded border border-border bg-background p-2 text-xs"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setDeleteOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="button" variant="destructive" size="sm" onClick={() => void handleConfirmDelete()} disabled={busy}>
                {busy ? "Deleting..." : "Delete Discussion"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-lg border border-border bg-card p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Report Discussion</h3>
              <button type="button" onClick={() => setReportOpen(false)} aria-label="Close">
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Reason for reporting..."
              className="w-full rounded border border-border bg-background p-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => setReportOpen(false)} disabled={busy}>
                Cancel
              </Button>
              <Button type="button" size="sm" onClick={() => void handleReport()} disabled={busy}>
                {busy ? "Submitting..." : "Submit Report"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
