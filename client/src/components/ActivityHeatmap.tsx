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

// Generate all dates for a year, starting from the first Monday
function generateYearDates(year: number): Array<{ date: string; count: number }> {
  const dates: Array<{ date: string; count: number }> = [];
  const start = new Date(year, 0, 1);
  // Go back to the first Monday
  const dayOfWeek = start.getDay(); // 0 = Sun, 1 = Mon, ...
  const offset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek; // days to go back to Monday
  start.setDate(start.getDate() + offset);

  const end = new Date(year + 1, 0, 1);
  const current = new Date(start);

  while (current < end) {
    dates.push({
      date: current.toISOString().split("T")[0],
      count: 0,
    });
    current.setDate(current.getDate() + 1);
  }
  return dates;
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

  const countsByDate = useMemo(() => {
    const map = new Map<string, number>();
    data.forEach((d) => map.set(d.date, d.count));
    return map;
  }, [data]);

  const allDates = useMemo(() => generateYearDates(year), [year]);

  const maxCount = useMemo(() => {
    return allDates.reduce((max, d) => Math.max(max, d.count), 0);
  }, [allDates]);

  const selectedDay = selectedDate ? countsByDate.get(selectedDate) ?? 0 : 0;

  const monthNames = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  // Day headers (Mon-Sun)
  const dayHeaders = ["M", "T", "W", "T", "F", "S", "S"];

  // Find month boundaries for month labels
  const monthBoundaries: Array<{ colIndex: number; label: string }> = [];
  const seenMonths = new Set<string>();
  allDates.forEach((d, i) => {
    const dateObj = new Date(d.date + "T00:00:00");
    const monthKey = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, "0")}`;
    if (!seenMonths.has(monthKey)) {
      seenMonths.add(monthKey);
      monthBoundaries.push({ colIndex: i, label: monthNames[dateObj.getMonth()] });
    }
  });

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
        {/* Month labels row */}
        <div className="flex flex-wrap gap-x-0.5 text-[10px] text-muted-foreground mb-2">
          {monthBoundaries.map((m) => (
            <span key={m.colIndex} style={{ marginLeft: `${m.colIndex * 13}px` }}>
              {m.label}
            </span>
          ))}
        </div>

        {/* Grid: 7 rows x N columns */}
        <div className="activity-grid overflow-x-auto pb-2">
          {dayHeaders.map((d, rowIdx) => (
            <div key={d} className="text-[10px] text-muted-foreground font-medium text-right w-[12px]">
              {d}
            </div>
          ))}
          {allDates.map((d, colIdx) => {
            const count = countsByDate.get(d.date) ?? 0;
            return (
              <div
                key={d.date}
                className={`h-[12px] w-[12px] rounded-sm transition-colors cursor-pointer border border-transparent ${getLevel(count, maxCount)}`}
                onMouseEnter={() => setSelectedDate(d.date)}
                onMouseLeave={() => setSelectedDate(null)}
                title={`${d.date}: ${count} submission${count !== 1 ? "s" : ""}`}
              />
            );
          })}
        </div>

        {/* Tooltip */}
        {selectedDate && selectedDay > 0 && (
          <div className="flex items-center gap-2 p-2 rounded bg-card border border-border text-xs shadow-sm">
            <span className="font-medium">{selectedDate}</span>
            <span className="text-muted-foreground">•</span>
            <span className="font-semibold">{selectedDay} submission{selectedDay !== 1 ? "s" : ""}</span>
          </div>
        )}
      </div>
    </div>
  );
}
