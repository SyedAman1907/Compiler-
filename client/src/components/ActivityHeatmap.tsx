"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

interface ActivityHeatmapProps {
  data: Array<{ date: string; count: number; accepted: number; uniqueSolved: number }>;
  year: number;
  totalSubmissions: number;
  totalAccepted: number;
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
function generateYearDates(year: number): string[] {
  const dates: string[] = [];
  const start = new Date(year, 0, 1);
  // Go back to the first Monday
  const dayOfWeek = start.getDay(); // 0 = Sun, 1 = Mon, ...
  const offset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek; // days to go back to Monday
  start.setDate(start.getDate() + offset);

  const end = new Date(year + 1, 0, 1);
  const current = new Date(start);

  while (current < end) {
    dates.push(current.toISOString().split("T")[0]);
    current.setDate(current.getDate() + 1);
  }
  return dates;
}

// Organize dates into 7 rows (Mon-Sun) x N columns (weeks)
function organizeIntoGrid(dates: string[]): string[][] {
  const grid: string[][] = [[], [], [], [], [], [], []]; // Mon=0 ... Sun=6
  dates.forEach((dateStr) => {
    const dateObj = new Date(dateStr + "T00:00:00");
    const dayIndex = dateObj.getDay(); // 0=Sun, 1=Mon, ...6=Sat
    const rowIndex = dayIndex === 0 ? 6 : dayIndex - 1; // Convert to Mon=0..Sun=6
    grid[rowIndex].push(dateStr);
  });
  return grid;
}

// Find month boundaries - the first column index where each month starts
function findMonthBoundaries(dates: string[]): Array<{ colIndex: number; label: string }> {
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const boundaries: Array<{ colIndex: number; label: string }> = [];
  const seenMonths = new Set<string>();
  dates.forEach((dateStr, colIndex) => {
    const dateObj = new Date(dateStr + "T00:00:00");
    const monthKey = `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, "0")}`;
    if (!seenMonths.has(monthKey)) {
      seenMonths.add(monthKey);
      boundaries.push({ colIndex, label: monthNames[dateObj.getMonth()] });
    }
  });
  return boundaries;
}

export function ActivityHeatmap({
  data,
  year,
  totalSubmissions,
  totalAccepted,
  activeDays,
  longestStreak,
  currentStreak,
  onYearChange,
}: ActivityHeatmapProps) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const countsByDate = useMemo(() => {
    const map = new Map<string, { count: number; accepted: number; uniqueSolved: number }>();
    data.forEach((d) => map.set(d.date, d));
    return map;
  }, [data]);

  const allDates = useMemo(() => generateYearDates(year), [year]);

  const grid = useMemo(() => organizeIntoGrid(allDates), [allDates]);

  const monthBoundaries = useMemo(() => findMonthBoundaries(allDates), [allDates]);

  // Calculate maxCount from actual data
  const maxCount = useMemo(() => {
    let max = 0;
    countsByDate.forEach((v) => { if (v.count > max) max = v.count; });
    return max;
  }, [countsByDate]);

  const dayHeaders = ["M", "T", "W", "T", "F", "S", "S"];

  const monthNames = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  const selectedDay = selectedDate ? countsByDate.get(selectedDate) : null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Coding Activity Heatmap</h2>
          <p className="text-xs text-muted-foreground">
            Activity in Asia/Kolkata timezone. Each square = one day.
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
          <span className="text-muted-foreground">Accepted</span>
          <span className="font-semibold text-[#10b981]">{totalAccepted}</span>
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
        {/* Month labels row - positioned above correct columns */}
        <div
          className="relative h-4 mb-1"
          style={{ width: `${allDates.length * 14}px` }}
        >
          {monthBoundaries.map((m, idx) => {
            const nextCol = monthBoundaries[idx + 1]?.colIndex ?? allDates.length;
            const width = (nextCol - m.colIndex) * 14;
            return (
              <span
                key={m.label}
                className="absolute text-[10px] text-muted-foreground font-medium select-none"
                style={{
                  left: `${m.colIndex * 14}px`,
                  width: `${Math.max(width, 20)}px`,
                  textAlign: "center",
                }}
              >
                {m.label}
              </span>
            );
          })}
        </div>

        {/* Grid: 7 rows x N columns */}
        <div className="activity-grid overflow-x-auto pb-2">
          <div className="flex h-[12px] items-start gap-[2px]">
            {grid.map((row, rowIdx) => (
              <div key={dayHeaders[rowIdx]} className="flex flex-col gap-[2px] min-w-[12px]">
                <span className="text-[10px] text-muted-foreground font-medium w-[12px] shrink-0">
                  {dayHeaders[rowIdx]}
                </span>
                {row.map((dateStr, colIdx) => {
                  const dayData = countsByDate.get(dateStr);
                  const count = dayData?.count ?? 0;
                  return (
                    <div
                      key={dateStr}
                      className={`h-[12px] w-[12px] rounded-sm transition-colors cursor-pointer border border-transparent ${getLevel(count, maxCount)}`}
                      onMouseEnter={() => setSelectedDate(dateStr)}
                      onMouseLeave={() => setSelectedDate(null)}
                      title={
                        dayData
                          ? `${dateStr}: ${dayData.count} submission${dayData.count !== 1 ? "s" : ""}, ${dayData.accepted} accepted, ${dayData.uniqueSolved} unique`
                          : `${dateStr}: No activity`
                      }
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {/* Tooltip */}
        {selectedDate && selectedDay && (
          <div className="flex items-center gap-3 p-2.5 rounded bg-card border border-border text-xs shadow-sm">
            <span className="font-medium">{selectedDate}</span>
            <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
              {selectedDay.count} submission{selectedDay.count !== 1 ? "s" : ""}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-green-100 text-green-800">
              {selectedDay.accepted} accepted
            </span>
            <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
              {selectedDay.uniqueSolved} unique
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
