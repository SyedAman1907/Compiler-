"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { api } from "@/services/api";
import { toast } from "@/components/ui/sonner";

interface ActivityHeatmapProps {
  studentId?: string;
  year?: number;
  className?: string;
}

interface DailyActivity {
  date: string;
  count: number;
}

export function ActivityHeatmap({
  studentId,
  year: initialYear,
  className,
}: ActivityHeatmapProps) {
  const [year, setYear] = useState<number>(initialYear || new Date().getFullYear());
  const [data, setData] = useState<Array<DailyActivity> | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const fetchHeatmap = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get("/api/student/activity-heatmap", {
        params: { year },
      });
      setData(res.data?.data?.daily || []);
    } catch (err: any) {
      setError(err?.response?.data?.message || "Failed to load activity heatmap");
      toast.error("Failed to load activity heatmap");
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    void fetchHeatmap();
  }, [fetchHeatmap]);

  if (!data) {
    return (
      <div
        ref={containerRef}
        className={`rounded-md border border-border bg-card p-4 ${className || ""}`}
      >
        {loading ? (
          <div className="flex items-center justify-center py-10">
            <div className="flex flex-col items-center gap-2">
              <div className="flex h-8 w-8 animate-pulse rounded-full bg-accent/20">
                <div className="h-8 w-8 rounded-full bg-accent"></div>
              </div>
              <p className="text-xs text-muted-foreground">Loading activity...</p>
            </div>
          </div>
        ) : (
          <div className="text-center py-10">
            <p className="text-sm text-muted-foreground">No activity data available</p>
          </div>
        )}
      </div>
    );
  }

  const maxCount = Math.max(...data.map((d) => d.count), 1);

  // Get color intensity based on count (0-4 scale)
  const getColorClass = (count: number): string => {
    if (count === 0) return "bg-[#ebedf0]";
    if (count === 1) return "bg-[#9be9a8]";
    if (count === 2) return "bg-[#40c463]";
    if (count === 3) return "bg-[#30a14e]";
    return "bg-[#216e39]";
  };

  // Get tooltip text
  const getTooltipText = (d: DailyActivity): string => {
    return `${d.date} (IST): ${d.count} submission${d.count !== 1 ? "s" : ""}`;
  };

  // Generate month labels
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  // Group days by month
  const monthStartIndices: number[] = [];
  data.forEach((d, i) => {
    const dateObj = new Date(d.date + "T00:00:00+05:30");
    if (dateObj.getDate() === 1) {
      monthStartIndices.push(i);
    }
  });

  const cellSize = 11;
  const cellGap = 2;

  return (
    <div
      ref={containerRef}
      className={`rounded-md border border-border bg-card p-4 ${className || ""}`}
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-foreground">Activity Heatmap</h2>
          <p className="text-xs text-muted-foreground">
            Submissions in Asia/Kolkata timezone
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setYear((y) => y - 1)}
            disabled={year <= 2020}
            className="h-8 rounded border border-input bg-background px-3 text-xs hover:bg-accent/50"
          >
            ←
          </button>
          <span className="text-sm font-medium w-16 text-center">{year}</span>
          <button
            onClick={() => setYear((y) => y + 1)}
            disabled={year >= new Date().getFullYear()}
            className="h-8 rounded border border-input bg-background px-3 text-xs hover:bg-accent/50"
          >
            →
          </button>
        </div>
      </div>

      <div className="mt-4">
        {/* Weekday labels */}
        <div className="flex items-end gap-x-[13px] mb-2 text-[10px] text-muted-foreground">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
            <div key={day} className="text-center">{day}</div>
          ))}
        </div>

        {/* Heatmap grid */}
        <div className="relative flex flex-col gap-x-[2px]">
          {Array.from({ length: 7 }).map((_, weekRow) => (
            <div
              key={weekRow}
              className="flex flex-col gap-y-[2px]"
            >
              {Array.from({ length: 52 }).map((_, weekCol) => {
                const dayIndex = weekCol * 7 + weekRow;
                const dayData = data[dayIndex];
                const isToday =
                  new Date(dayData.date + "T00:00:00+05:30").toDateString() ===
                  new Date().toDateString();

                return (
                  <div
                    key={dayData.date}
                    className={`rounded-sm transition-all duration-200 ${getColorClass(dayData.count)} ${isToday ? "ring-1 ring-ring" : ""}`}
                    style={{
                      width: cellSize,
                      height: cellSize,
                    }}
                    title={getTooltipText(dayData)}
                  />
                );
              })}
            </div>
          ))}
        </div>

        {/* Month labels */}
        <div className="mt-2 flex justify-between text-[10px] text-muted-foreground">
          {monthStartIndices.map((idx) => {
            const d = new Date(data[idx].date + "T00:00:00+05:30");
            return <span key={data[idx].date}>{months[d.getMonth()]}</span>;
          })}
        </div>

        {/* Legend */}
        <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-sm bg-[#ebedf0]" />
            <span>0</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-sm bg-[#9be9a8]" />
            <span>1</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-sm bg-[#30a14e]" />
            <span>2</span>
          </div>
          <div className="flex items-center gap-1">
            <div className="w-3 h-3 rounded-sm bg-[#216e39]" />
            <span>3+</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ActivityHeatmap;
