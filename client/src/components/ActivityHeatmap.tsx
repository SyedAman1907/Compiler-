"use client";

import { useMemo, useState } from "react";

export interface ActivityHeatmapDay {
  /** YYYY-MM-DD in Asia/Kolkata */
  date: string;
  count: number;
  accepted?: number;
  uniqueSolved?: number;
}

interface ActivityHeatmapProps {
  data: ActivityHeatmapDay[];
  totalSubmissions: number;
  totalAccepted?: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
}

const LEVELS = ["bg-muted", "bg-green-100", "bg-green-300", "bg-green-500", "bg-green-700"];
const LEVEL_LABELS = ["None", "Low", "Moderate", "High", "Peak"];

const MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000; // Asia/Kolkata = UTC+05:30 (no DST)
const WINDOW_DAYS = 370;

// Cell geometry — one column per ISO week, Mon..Sun top to bottom.
const CELL = 12;
const GAP = 3;
const STEP = CELL + GAP;

function getLevel(count: number, maxCount: number): string {
  if (count === 0 || maxCount === 0) return LEVELS[0];
  const ratio = count / maxCount;
  if (ratio <= 0.25) return LEVELS[1];
  if (ratio <= 0.5) return LEVELS[2];
  if (ratio <= 0.75) return LEVELS[3];
  return LEVELS[4];
}

/** UTC-midnight timestamp (ms) of a YYYY-MM-DD calendar date. */
function parseDay(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Today (IST) as a UTC-midnight timestamp, computed without local timezone. */
function istTodayMs(): number {
  const d = new Date(Date.now() + IST_OFFSET_MS);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

interface HeatmapCell {
  date: string;
  /** false for padding days outside the data range (kept for week alignment) */
  inRange: boolean;
}

interface HeatmapModel {
  dayMap: Map<string, ActivityHeatmapDay>;
  weeks: HeatmapCell[][];
  monthLabels: Array<{ col: number; label: string }>;
  maxCount: number;
  startDate: string;
  endDate: string;
}

function buildModel(data: ActivityHeatmapDay[]): HeatmapModel {
  const dayMap = new Map<string, ActivityHeatmapDay>();
  for (const d of data) dayMap.set(d.date, d);

  // Window from the payload; while loading, show the same rolling window with
  // empty cells (never fabricated activity).
  let startMs: number;
  let endMs: number;
  if (data.length > 0) {
    startMs = parseDay(data[0].date);
    endMs = parseDay(data[data.length - 1].date);
  } else {
    endMs = istTodayMs();
    startMs = endMs - (WINDOW_DAYS - 1) * MS_PER_DAY;
  }

  // Pad both ends so the grid starts on a Monday and ends on a Sunday —
  // exactly one column per ISO week, never a vertical stack.
  const startDow = new Date(startMs).getUTCDay(); // 0=Sun..6=Sat
  const gridStart = startMs - (startDow === 0 ? 6 : startDow - 1) * MS_PER_DAY;
  const endDow = new Date(endMs).getUTCDay();
  const gridEnd = endMs + (endDow === 0 ? 0 : 7 - endDow) * MS_PER_DAY;

  const weeks: HeatmapCell[][] = [];
  for (let w = gridStart; w <= gridEnd; w += 7 * MS_PER_DAY) {
    const col: HeatmapCell[] = [];
    for (let i = 0; i < 7; i++) {
      const ms = w + i * MS_PER_DAY;
      col.push({ date: new Date(ms).toISOString().slice(0, 10), inRange: ms >= startMs && ms <= endMs });
    }
    weeks.push(col);
  }

  // Month labels sit above the week in which the month starts (its 1st day),
  // matching GitHub's contribution graph. Labels are always >= 4 weeks apart,
  // so they can never overlap.
  const monthLabels: Array<{ col: number; label: string }> = [];
  weeks.forEach((col, colIdx) => {
    for (const cell of col) {
      if (cell.inRange && cell.date.endsWith("-01")) {
        monthLabels.push({ col: colIdx, label: MONTHS[Number(cell.date.slice(5, 7)) - 1] });
      }
    }
  });

  let maxCount = 0;
  dayMap.forEach((d) => {
    if (d.count > maxCount) maxCount = d.count;
  });

  return {
    dayMap,
    weeks,
    monthLabels,
    maxCount,
    startDate: new Date(startMs).toISOString().slice(0, 10),
    endDate: new Date(endMs).toISOString().slice(0, 10),
  };
}

export function ActivityHeatmap({
  data,
  totalSubmissions,
  totalAccepted,
  activeDays,
  currentStreak,
  longestStreak,
}: ActivityHeatmapProps) {
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const model = useMemo(() => buildModel(data), [data]);
  const selectedDay = selectedDate ? model.dayMap.get(selectedDate) : undefined;

  const stats: Array<{ label: string; value: number; accent?: boolean }> = [
    { label: "Total Submissions", value: totalSubmissions },
    { label: "Accepted", value: totalAccepted ?? 0, accent: true },
    { label: "Active Days", value: activeDays },
    { label: "Current Streak", value: currentStreak, accent: true },
    { label: "Longest Streak", value: longestStreak },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Coding Activity Heatmap</h2>
          <p className="text-xs text-muted-foreground">
            {model.startDate} → {model.endDate} • Asia/Kolkata • each square = one day • one column = one week
          </p>
        </div>
        <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
          <span>{activeDays} active day{activeDays === 1 ? "" : "s"}</span>
          <span className="text-border">•</span>
          <span>{model.weeks.length} weeks</span>
        </div>
      </div>

      {/* Summary stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {stats.map((s) => (
          <div key={s.label} className="flex flex-col gap-0.5">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">{s.label}</span>
            <span className={`text-lg font-semibold leading-none ${s.accent ? "text-[#10b981]" : ""}`}>
              {s.value}
            </span>
          </div>
        ))}
      </div>

      {/* Grid — single horizontal scroll container (labels scroll with cells) */}
      <div className="overflow-x-auto pb-1">
        <div className="inline-flex gap-2 min-w-max">
          {/* Weekday labels, aligned with the 7 rows */}
          <div className="flex flex-col gap-[3px] pt-[18px] shrink-0">
            {DAY_LABELS.map((label, i) => (
              <span
                key={`${label}-${i}`}
                className="h-[12px] leading-[12px] text-[10px] text-muted-foreground font-medium w-[14px]"
              >
                {label}
              </span>
            ))}
          </div>

          <div className="shrink-0">
            {/* Month labels, positioned over the week where each month starts */}
            <div className="relative h-[14px] mb-1" style={{ width: `${model.weeks.length * STEP - GAP}px` }}>
              {model.monthLabels.map((m) => (
                <span
                  key={`${m.label}-${m.col}`}
                  className="absolute top-0 text-[10px] leading-[14px] text-muted-foreground font-medium select-none"
                  style={{ left: `${m.col * STEP}px` }}
                >
                  {m.label}
                </span>
              ))}
            </div>

            {/* 7 weekday rows x N weekly columns */}
            <div className="flex flex-col gap-[3px]">
              {DAY_LABELS.map((_, rowIdx) => (
                <div key={rowIdx} className="flex gap-[3px]">
                  {model.weeks.map((week, colIdx) => {
                    const cell = week[rowIdx];
                    if (!cell.inRange) {
                      return <div key={`${colIdx}-${cell.date}`} className="h-[12px] w-[12px]" aria-hidden />;
                    }
                    const dayData = model.dayMap.get(cell.date);
                    const count = dayData?.count ?? 0;
                    const label =
                      count > 0
                        ? `${cell.date}: ${count} submission${count === 1 ? "" : "s"}${dayData?.accepted ? `, ${dayData.accepted} accepted` : ""}`
                        : `${cell.date}: no submissions`;
                    return (
                      <div
                        key={`${colIdx}-${cell.date}`}
                        className={`h-[12px] w-[12px] rounded-[2px] border border-transparent cursor-pointer transition-colors ${getLevel(count, model.maxCount)}`}
                        title={label}
                        aria-label={label}
                        onMouseEnter={() => setSelectedDate(cell.date)}
                        onMouseLeave={() => setSelectedDate(null)}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Intensity legend + selected day detail */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
          <span>Less</span>
          {LEVELS.map((level, i) => (
            <span key={level} className={`h-[10px] w-[10px] rounded-[2px] ${level}`} title={LEVEL_LABELS[i]} />
          ))}
          <span>More</span>
        </div>

        {selectedDate && (
          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
            <span className="font-medium text-foreground">{selectedDate}</span>
            {selectedDay && selectedDay.count > 0 ? (
              <>
                <span className="px-1.5 py-0.5 rounded bg-muted">
                  {selectedDay.count} submission{selectedDay.count === 1 ? "" : "s"}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-green-100 text-green-800">
                  {selectedDay.accepted ?? 0} accepted
                </span>
                <span className="px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                  {selectedDay.uniqueSolved ?? 0} unique
                </span>
              </>
            ) : (
              <span className="px-1.5 py-0.5 rounded bg-muted">No activity</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
