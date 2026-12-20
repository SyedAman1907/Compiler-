"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface ActivityHeatmapProps {
  data: Array<{ date: string; count: number }>;
  year: number;
  totalSubmissions: number;
  activeDays: number;
  longestStreak: number;
  currentStreak: number;
  onYearChange?: (year: number) => void;
}

const LEVELS = ["bg-muted", "bg-green-100", "bg-green-300", "bg-green-500", "bg-green-700"];

function getLevel(count: number, maxCount: number): string {
  if (count === 0) return LEVELS[0];
  if (maxCount === 0) return LEVELS[0];
  const ratio = count / maxCount;
  if (ratio <= 0.25) return LEVELS[1];
  if (ratio <= 0.5) return LEVELS[2];
  if (ratio <= 0.75) return LEVELS[3];
  return LEVELS[4];
}

export function ActivityHeatmap({
  data,
  year,
  totalSubmissions,
  activeDays,
  longestStreak,
  currentStreak,
  onYearChange,
}: ActivityHeatmapProps) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const maxCount = useMemo(() => {
    return data.reduce((max, d) => Math.max(max, d.count), 0);
  }, [data]);

  const selectedDay = selectedDate ? data.find((d) => d.date === selectedDate) : null;

  const monthNames = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  // Group by month for month labels
  const monthStartDates: Array<{ date: string; label: string }> = [];
  const seenMonths = new Set<string>();
  for (const d of data) {
    const date = new Date(d.date + "T00:00:00");
    const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    if (!seenMonths.has(monthKey)) {
      seenMonths.add(monthKey);
      monthStartDates.push({ date: d.date, label: monthNames[date.getMonth()] });
    }
  }

  // Day headers (Mon-Sun starting from Monday to match LeetCode style)
  const dayHeaders = ["M", "T", "W", "T", "F", "S", "S"];

  // Get first day of year and pad to align weeks
  const firstDay = new Date(`${year}-01-01`);
  const firstDayOfWeek = firstDay.getDay(); // 0=Sun, 1=Mon, ...
  // LeetCode starts week on Monday; offset to align first day to Monday column
  const mondayOffset = (firstDayOfWeek + 6) % 7;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Coding Activity Heatmap</h2>
          <p className="text-xs text-muted-foreground">
            Submissions in Asia/Kolkata timezone. Each square = one day.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => onYearChange?.(year - 1)}
            disabled={year <= 2024}
            className="p-1.5 rounded hover:bg-muted text-muted-foreground disabled:opacity-50"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="text-sm font-medium">{year}</span>
          <button
            onClick={() => onYearChange?.(year + 1)}
            disabled={year >= new Date().getFullYear() + 1}
            className="p-1.5 rounded hover:bg-muted text-muted-foreground disabled:opacity-50"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <div className="flex flex-col gap-0.5">
          <span className="text-muted-foreground">Total Submissions</span>
          <span className="font-semibold">{totalSubmissions}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-muted-foreground">Active Days</span>
          <span className="font-semibold">{activeDays}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-muted-foreground">Current Streak</span>
          <span className="font-semibold text-[#10b981]">{currentStreak}</span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-muted-foreground">Longest Streak</span>
          <span className="font-semibold">{longestStreak}</span>
        </div>
      </div>

      {/* Heatmap grid */}
      <div className="space-y-3">
        {/* Month labels */}
        <div className="flex items-start gap-x-1.5 text-[10px] text-muted-foreground">
          {monthStartDates.map((m) => (
            <span key={m.date} className="min-w-[32px] text-right">
              {m.label}
            </span>
          ))}
        </div>

        {/* Grid */}
        <div className="relative">
          {/* Day column labels on left */}
          <div className="absolute left-0 top-0 flex flex-col gap-[10px] text-[10px] text-muted-foreground font-medium pr-2">
            {dayHeaders.map((d) => (
              <div key={d} className="h-[10px] text-right">
                {d}
              </div>
            ))}
          </div>

          {/* Heatmap cells */}
          <div className="ml-20 grid grid-cols-7 gap-1.5">
            {/* Pad cells for alignment */}
            {Array.from({ length: mondayOffset }).map((_, i) => (
              <div key={`pad-${i}`} className="h-[10px] w-[10px] rounded-sm" />
            ))}
            {data.map((day, idx) => (
              <div
                key={day.date}
                className={`h-[10px] w-[10px] rounded-sm transition-colors cursor-pointer border border-transparent ${getLevel(day.count, maxCount)}`}
                onMouseEnter={() => setSelectedDate(day.date)}
                onMouseLeave={() => setSelectedDate(null)}
                title={`${day.date}: ${day.count} submission${day.count !== 1 ? "s" : ""}`}
              />
            ))}
          </div>
        </div>

        {/* Tooltip */}
        {selectedDay && selectedDay.count > 0 && (
          <div className="flex items-center gap-2 p-2 rounded bg-card border border-border text-xs shadow-sm">
            <span className="font-medium">{selectedDay.date}</span>
            <span className="text-muted-foreground">•</span>
            <span className="font-semibold">{selectedDay.count} submission{selectedDay.count !== 1 ? "s" : ""}</span>
          </div>
        )}
      </div>
    </div>
  );
}
