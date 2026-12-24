import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, CheckCheck, X } from "lucide-react";
import { api } from "@/services/api";
import { getSocket } from "@/services/socket";
import { toast } from "@/components/ui/sonner";

interface NotificationItem {
  id: string;
  title: string;
  content?: string;
  message?: string;
  type?: string;
  isRead: boolean;
  link?: string | null;
  createdAt: string;
}

export interface WorkspaceNotificationBellProps {
  /** Keep navigation disabled during protected/fullscreen assessment */
  blockNavigation?: boolean;
  buttonClassName?: string;
  buttonStyle?: React.CSSProperties;
}

export const WorkspaceNotificationBell: React.FC<WorkspaceNotificationBellProps> = ({
  blockNavigation = true,
  buttonClassName,
  buttonStyle,
}) => {
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["workspace-notifications"],
    queryFn: async () => {
      const res = await api.get("/notifications?limit=20");
      const raw = res.data?.data?.notifications || res.data?.data || [];
      const list: NotificationItem[] = Array.isArray(raw) ? raw : [];
      const unread = list.filter((n) => !n.isRead).length;
      return { list, unread };
    },
    refetchInterval: 20000,
    refetchIntervalInBackground: false,
  });

  useEffect(() => {
    const socket = getSocket();
    if (!socket) return;
    const onRealtime = () => {
      void queryClient.invalidateQueries({ queryKey: ["workspace-notifications"] });
      void queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    };
    socket.on("notification:new", onRealtime);
    socket.on("notification", onRealtime);
    socket.on("lab:feedback:open", onRealtime);
    socket.on("violation:reviewed", onRealtime);
    socket.on("assessment:reactivated", onRealtime);
    return () => {
      socket.off("notification:new", onRealtime);
      socket.off("notification", onRealtime);
      socket.off("lab:feedback:open", onRealtime);
      socket.off("violation:reviewed", onRealtime);
      socket.off("assessment:reactivated", onRealtime);
    };
  }, [queryClient]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  const list = data?.list || [];
  const unread = data?.unread || 0;

  async function handleMarkRead(id: string) {
    setBusyId(id);
    try {
      await api.patch(`/notifications/${id}/read`);
      await refetch();
      void queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
    } catch {
      toast.error("Failed to mark notification as read");
    } finally {
      setBusyId(null);
    }
  }

  async function handleMarkAllRead() {
    setMarkingAll(true);
    try {
      await api.post("/notifications/read-all");
      await refetch();
      void queryClient.invalidateQueries({ queryKey: ["notifications-unread-count"] });
      toast.success("All notifications marked as read");
    } catch {
      toast.error("Failed to mark all notifications as read");
    } finally {
      setMarkingAll(false);
    }
  }

  return (
    <div
      ref={rootRef}
      className="relative inline-flex"
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((prev) => !prev);
          if (!open) void refetch();
        }}
        className={
          buttonClassName ||
          "relative inline-flex items-center justify-center rounded border p-1.5 hover:border-[#FF6D24]"
        }
        style={buttonStyle}
        aria-label="Notifications"
        title="Notifications"
      >
        <Bell className="h-3.5 w-3.5" />
        {unread > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF6D24] px-1 text-[10px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Notifications panel"
          className="absolute right-0 top-full z-[80] mt-2 w-80 sm:w-96 rounded-xl border border-border bg-card text-foreground shadow-2xl pointer-events-auto"
        >
          <div className="flex items-center justify-between border-b border-border px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#FF6D24]" />
              <span className="text-xs font-bold">Notifications</span>
              {unread > 0 && (
                <span className="rounded-full bg-[#FF6D24]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#FF6D24]">
                  {unread} unread
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={markingAll || unread === 0}
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium text-primary hover:bg-muted disabled:opacity-40"
                title="Mark all as read"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark all read
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label="Close notifications"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-border text-left">
            {isLoading ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                Loading notifications...
              </div>
            ) : list.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">
                No notifications yet.
              </div>
            ) : (
              list.map((n) => (
                <div
                  key={n.id}
                  className={`px-3.5 py-2.5 text-xs transition-colors ${
                    n.isRead ? "bg-card opacity-75" : "bg-amber-50/40 dark:bg-amber-950/20"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="font-semibold text-foreground leading-snug">{n.title}</div>
                      {(n.content || n.message) && (
                        <p className="text-[11px] text-muted-foreground leading-relaxed">
                          {n.content || n.message}
                        </p>
                      )}
                      <div className="flex items-center gap-2 text-[10px] text-muted-foreground pt-0.5">
                        <span>
                          {new Date(n.createdAt).toLocaleString("en-IN", {
                            timeZone: "Asia/Kolkata",
                            dateStyle: "short",
                            timeStyle: "short",
                          })}{" "}
                          IST
                        </span>
                        {blockNavigation && n.link && (
                          <span className="text-[10px] italic">
                            (View details after exiting assessment)
                          </span>
                        )}
                      </div>
                    </div>
                    {!n.isRead && (
                      <button
                        type="button"
                        disabled={busyId === n.id}
                        onClick={() => void handleMarkRead(n.id)}
                        className="shrink-0 inline-flex items-center gap-1 rounded border border-border px-2 py-0.5 text-[10px] font-medium hover:bg-muted disabled:opacity-50"
                      >
                        <Check className="h-3 w-3" />
                        Read
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
