"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  CalendarDays,
  CheckCircle2,
  Code2,
  GitPullRequest,
  Loader2,
  Swords,
  Trophy,
} from "lucide-react";
import { api } from "@/services/api";
import { getSocket } from "@/services/socket";

export type ActivityView = "month" | "quarter" | "year";
export type ActivityScope = "ALL" | "LAB" | "PRACTICE" | "BATTLE" | "CONTEST";
export type ActivityCellStatus = "SOLVED" | "ATTEMPTED" | "NONE" | "FUTURE";

export interface ActivityHeatmapDay {
  date: string; // YYYY-MM-DD in Asia/Kolkata
  status?: ActivityCellStatus;
  count: number;
  accepted?: number;
  failed?: number;
  uniqueSolved?: number;
  points?: number;
  languages?: string[];
  contributions?: number;
  contestsParticipated?: number;
  contestsWon?: number;
}

export interface ActivityMonthlySummary {
  month: number; // 1..12
  problemsSolved: number;
  totalSubmissions: number;
  contributions: number;
  contestsParticipated: number;
  contestsWon: number;
  activeDays: number;
}

interface ActivityHeatmapPayload {
  year: number;
  month: number;
  timezone: string;
  today: string;
  isLeapYear: boolean;
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
  totalSubmissions: number;
  totalAccepted: number;
  maxDailyCount: number;
  availableYears: number[];
  monthlySummaries?: ActivityMonthlySummary[];
  days: ActivityHeatmapDay[];
}

export interface ActivityHeatmapProps {
  identifier?: string;
  connected?: boolean;
  isStaffView?: boolean;
  defaultView?: ActivityView;
  compact?: boolean;
  data?: ActivityHeatmapDay[];
  totalSubmissions?: number;
  totalAccepted?: number;
  activeDays?: number;
  currentStreak?: number;
  longestStreak?: number;
  onStreakChange?: (streak: number) => void;
}

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const MONTHS_FULL = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const IST_OFFSET_MS = 330 * 60 * 1000;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month1: number): number {
  if (month1 === 2) return isLeapYear(year) ? 29 : 28;
  if (month1 === 4 || month1 === 6 || month1 === 9 || month1 === 11) return 30;
  return 31;
}

function istTodayParts(): { key: string; year: number; month: number } {
  const d = new Date(Date.now() + IST_OFFSET_MS);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = String(d.getUTCDate()).padStart(2, "0");
  return {
    key: `${year}-${String(month).padStart(2, "0")}-${day}`,
    year,
    month,
  };
}

function formatDateHeading(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/**
 * Contribution intensity classes preserving approved RGMCSE forest-green (#2D493B)
 * & warm ivory (#F3EADB) palette across light and dark modes.
 */
function getIntensityClass(entry: ActivityHeatmapDay | undefined, maxCount: number, isFuture: boolean): string {
  if (isFuture) {
    return "bg-muted/35 dark:bg-zinc-900/30 opacity-45";
  }
  const activityScore =
    (entry?.count ?? 0) +
    (entry?.contributions ?? 0) +
    (entry?.contestsParticipated ?? 0);
  if (activityScore <= 0) {
    return "bg-[#F3EADB]/65 dark:bg-zinc-800/80";
  }
  const ratio = maxCount > 0 ? activityScore / maxCount : 1;
  if (ratio <= 0.25) return "bg-[#2D493B]/30 dark:bg-[#2D493B]/50";
  if (ratio <= 0.5) return "bg-[#2D493B]/55 dark:bg-[#3d6651]";
  if (ratio <= 0.75) return "bg-[#2D493B]/80 dark:bg-[#4e8569]";
  return "bg-[#2D493B] dark:bg-[#66a887]";
}

interface MonthCalendarCell {
  date: string | null; // null for invisible alignment spacer before 1st / after last day
  dayNum: number | null;
  dow: number;
  isToday: boolean;
  isFuture: boolean;
  entry?: ActivityHeatmapDay;
}

interface MonthGrid {
  month: number; // 1..12
  label: string;
  columns: MonthCalendarCell[][]; // independent weekly columns for THIS month ONLY
}

/**
 * Builds 12 strictly independent monthly calendar grids (Sun..Sat vertical rows).
 * Two different months NEVER share a weekly column (e.g., Jan 31, 2027 sits under
 * Sunday in Jan's last column; Feb 1, 2027 starts Mon in Feb's FIRST column).
 */
export function buildIndependentYearMonths(
  year: number,
  dayMap: Map<string, ActivityHeatmapDay>,
  todayKey: string
): MonthGrid[] {
  const months: MonthGrid[] = [];
  for (let m = 1; m <= 12; m++) {
    const dim = daysInMonth(year, m);
    const firstDow = new Date(Date.UTC(year, m - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
    const colCount = Math.ceil((firstDow + dim) / 7);
    const columns: MonthCalendarCell[][] = [];
    for (let c = 0; c < colCount; c++) {
      const col: MonthCalendarCell[] = [];
      for (let dow = 0; dow < 7; dow++) {
        const dayNum = c * 7 + dow - firstDow + 1;
        if (dayNum < 1 || dayNum > dim) {
          col.push({ date: null, dayNum: null, dow, isToday: false, isFuture: false });
        } else {
          const mm = String(m).padStart(2, "0");
          const dd = String(dayNum).padStart(2, "0");
          const date = `${year}-${mm}-${dd}`;
          col.push({
            date,
            dayNum,
            dow,
            isToday: date === todayKey,
            isFuture: date > todayKey,
            entry: dayMap.get(date),
          });
        }
      }
      columns.push(col);
    }
    months.push({ month: m, label: MONTHS_SHORT[m - 1], columns });
  }
  return months;
}

export function ActivityHeatmap({
  identifier = "me",
  connected = true,
  compact = false,
  data: legacyData,
  currentStreak: legacyCurrentStreak,
  longestStreak: legacyLongestStreak,
  onStreakChange,
}: ActivityHeatmapProps) {
  const queryClient = useQueryClient();
  const today = useMemo(() => istTodayParts(), []);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(1120);

  const [year, setYear] = useState<number>(today.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(today.month);
  const [hoveredCell, setHoveredCell] = useState<{
    date: string;
    isFuture: boolean;
    entry?: ActivityHeatmapDay;
  } | null>(null);

  const isSelf = !identifier || identifier.toLowerCase() === "me";
  const endpoint = isSelf
    ? "/portal/student/activity-heatmap"
    : `/portal/students/${encodeURIComponent(identifier)}/activity-heatmap`;

  // Measure actual dashboard container width to auto-size cells for ZERO desktop scroll
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setContainerWidth(el.clientWidth);
    };
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  const {
    data: payload,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<ActivityHeatmapPayload>({
    queryKey: ["activity-heatmap", identifier, "year", year],
    queryFn: async () => {
      const res = await api.get(endpoint, {
        params: { view: "year", year, scope: "ALL" },
      });
      return res.data.data;
    },
    enabled: connected && Boolean(identifier),
    staleTime: 25_000,
  });

  // Notify parent dashboard hero streak badge
  useEffect(() => {
    if (payload && onStreakChange) {
      onStreakChange(payload.currentStreak);
    }
  }, [payload, onStreakChange]);

  // Real-time refresh after genuine submissions / contributions / contest results
  useEffect(() => {
    if (!connected || !isSelf) return;
    const socket = getSocket();
    if (!socket) return;
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ["activity-heatmap"] });
    };
    socket.on("activity:updated", refresh);
    socket.on("submission:accepted", refresh);
    socket.on("leaderboard:update", refresh);
    return () => {
      socket.off("activity:updated", refresh);
      socket.off("submission:accepted", refresh);
      socket.off("leaderboard:update", refresh);
    };
  }, [connected, isSelf, queryClient]);

  // Clamp selected month when changing years
  useEffect(() => {
    if (year === today.year && selectedMonth > today.month) {
      setSelectedMonth(today.month);
    }
  }, [year, today.year, today.month, selectedMonth]);

  const effectiveDays = connected && payload ? payload.days : legacyData || [];
  const todayKey = payload?.today || today.key;

  const dayMap = useMemo(() => {
    const map = new Map<string, ActivityHeatmapDay>();
    for (const d of effectiveDays) map.set(d.date, d);
    return map;
  }, [effectiveDays]);

  const months = useMemo(
    () => buildIndependentYearMonths(year, dayMap, todayKey),
    [year, dayMap, todayKey]
  );

  const maxDailyCount = useMemo(() => {
    let m = 0;
    for (const d of effectiveDays) {
      const score = (d.count ?? 0) + (d.contributions ?? 0) + (d.contestsParticipated ?? 0);
      if (score > m) m = score;
    }
    return m;
  }, [effectiveDays]);

  // Exact single-row 12 × 1 desktop cell geometry (zero horizontal scrollbar!)
  const isDesktopSingleRow = containerWidth >= 720 && !compact;
  const totalWeekCols = useMemo(
    () => months.reduce((acc, m) => acc + m.columns.length, 0),
    [months]
  );

  const layout = useMemo(() => {
    if (!isDesktopSingleRow) {
      return { cell: 11, intraGap: 2, monthGap: 8, weekdayW: 22 };
    }
    const weekdayW = 24;
    const monthGap = containerWidth >= 1050 ? 7 : 5;
    const intraGap = containerWidth >= 1050 ? 2 : 1.5;
    const internalGaps = Math.max(0, totalWeekCols - 12) * intraGap;
    const interMonthGaps = 11 * monthGap;
    const safety = 4;
    const available = containerWidth - weekdayW - interMonthGaps - internalGaps - safety;
    const cell = Math.max(7, Math.min(16, Math.floor((available / totalWeekCols) * 10) / 10));
    return { cell, intraGap, monthGap, weekdayW };
  }, [containerWidth, isDesktopSingleRow, totalWeekCols]);

  // Monthly statistics derived from single API payload (zero extra calls on click!)
  const activeSummary: ActivityMonthlySummary = useMemo(() => {
    const fromApi = payload?.monthlySummaries?.find((s) => s.month === selectedMonth);
    if (fromApi) return fromApi;

    // Fallback derivation from loaded daily rows if API response is legacy shape
    const prefix = `${year}-${String(selectedMonth).padStart(2, "0")}-`;
    let problemsSolved = 0;
    let totalSubmissions = 0;
    let contributions = 0;
    let contestsParticipated = 0;
    let contestsWon = 0;
    let activeDays = 0;
    for (const d of effectiveDays) {
      if (!d.date.startsWith(prefix)) continue;
      problemsSolved += d.uniqueSolved ?? 0;
      totalSubmissions += d.count ?? 0;
      contributions += d.contributions ?? 0;
      contestsParticipated += d.contestsParticipated ?? 0;
      contestsWon += d.contestsWon ?? 0;
      if ((d.count ?? 0) > 0 || (d.contributions ?? 0) > 0 || (d.contestsParticipated ?? 0) > 0) {
        activeDays += 1;
      }
    }
    return {
      month: selectedMonth,
      problemsSolved,
      totalSubmissions,
      contributions,
      contestsParticipated,
      contestsWon,
      activeDays,
    };
  }, [payload?.monthlySummaries, effectiveDays, year, selectedMonth]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>(payload?.availableYears || []);
    set.add(today.year);
    set.add(today.year - 1);
    set.add(year);
    return Array.from(set).sort((a, b) => b - a);
  }, [payload?.availableYears, today.year, year]);

  const currentStreak = payload?.currentStreak ?? legacyCurrentStreak ?? 0;
  const longestStreak = payload?.longestStreak ?? legacyLongestStreak ?? 0;

  const statCards = [
    { label: "Problems Solved", value: activeSummary.problemsSolved, icon: CheckCircle2, accent: true },
    { label: "Total Submissions", value: activeSummary.totalSubmissions, icon: Code2 },
    { label: "Contributions", value: activeSummary.contributions, icon: GitPullRequest },
    { label: "Contests Participated", value: activeSummary.contestsParticipated, icon: Swords },
    { label: "Contests Won", value: activeSummary.contestsWon, icon: Trophy, coral: true },
    { label: "Active Days", value: activeSummary.activeDays, icon: CalendarDays },
  ];

  const buildTooltipText = (cell: MonthCalendarCell): string => {
    if (!cell.date) return "";
    if (cell.isFuture) return `${formatDateHeading(cell.date)} — Future date`;
    const e = cell.entry;
    const total = e?.count ?? 0;
    const acc = e?.accepted ?? 0;
    const solved = e?.uniqueSolved ?? 0;
    const contrib = e?.contributions ?? 0;
    const cp = e?.contestsParticipated ?? 0;
    const cw = e?.contestsWon ?? 0;
    if (total === 0 && contrib === 0 && cp === 0) {
      return `${formatDateHeading(cell.date)} — No activity`;
    }
    const parts = [
      `${formatDateHeading(cell.date)}`,
      `Solved: ${solved}`,
      `Submissions: ${total} (${acc} accepted)`,
    ];
    if (contrib > 0) parts.push(`Contributions: ${contrib}`);
    if (cp > 0) parts.push(`Contests: ${cp}${cw > 0 ? ` (${cw} won)` : ""}`);
    return parts.join(" • ");
  };

  return (
    <div ref={containerRef} className="w-full space-y-3 overflow-x-clip">
      {/* Compact Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h2 className="text-sm font-bold tracking-tight text-[#2D493B] dark:text-[#F3EADB]">
            Annual Coding Activity
          </h2>
          <span className="text-[11px] text-muted-foreground">
            {year} • Asia/Kolkata
            {isLeapYear(year) ? " • Leap Year" : ""}
          </span>
          <span className="hidden sm:inline text-border">•</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2D493B] dark:text-emerald-300">
            <Award className="h-3 w-3 text-[#FF7F50]" />
            Streak: {currentStreak}d (Best {longestStreak}d)
          </span>
          {isFetching && !isLoading && (
            <Loader2 className="h-3 w-3 animate-spin text-[#FF7F50]" />
          )}
        </div>

        <div className="flex items-center gap-2">
          {/* Less - More Legend */}
          <div className="hidden sm:flex items-center gap-1 text-[10px] text-muted-foreground">
            <span>Less</span>
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#F3EADB]/65 dark:bg-zinc-800/80" />
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2D493B]/30 dark:bg-[#2D493B]/50" />
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2D493B]/55 dark:bg-[#3d6651]" />
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2D493B]/80 dark:bg-[#4e8569]" />
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2D493B] dark:bg-[#66a887]" />
            <span>More</span>
          </div>

          <select
            aria-label="Select activity year"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="h-7 rounded-md border border-[#2D493B]/20 dark:border-zinc-700 bg-background px-2 text-xs font-semibold text-[#2D493B] dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#FF7F50]"
          >
            {yearOptions.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isError && (
        <div className="rounded-md border border-red-300 bg-red-50 dark:bg-red-950/30 px-3 py-1.5 text-xs text-red-700 dark:text-red-300 flex items-center justify-between">
          <span>Unable to load activity data for {year}.</span>
          <button type="button" onClick={() => void refetch()} className="font-semibold underline">
            Retry
          </button>
        </div>
      )}

      {/* 12 × 1 SINGLE HORIZONTAL ROW ON DESKTOP — NO HORIZONTAL SCROLL */}
      {isLoading && !payload ? (
        <div className="h-[118px] flex items-center justify-center text-xs text-muted-foreground gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-[#2D493B]" />
          Loading {year} activity…
        </div>
      ) : isDesktopSingleRow ? (
        <div className="flex items-start w-full" style={{ gap: `${layout.monthGap}px` }}>
          {/* Single shared weekday label column (Sun -> Sat) */}
          <div
            className="flex flex-col shrink-0 select-none"
            style={{
              width: `${layout.weekdayW}px`,
              paddingTop: "19px",
              gap: `${layout.intraGap}px`,
            }}
          >
            {WEEKDAYS.map((wd) => (
              <span
                key={wd}
                className="flex items-center justify-end pr-1 text-[8.5px] font-medium text-muted-foreground leading-none"
                style={{ height: `${layout.cell}px` }}
              >
                {wd}
              </span>
            ))}
          </div>

          {/* 12 Independent Monthly Calendars side by side */}
          {months.map((m) => {
            const isSelected = selectedMonth === m.month;
            return (
              <div
                key={m.month}
                data-month-grid={m.label}
                className={`flex flex-col shrink-0 rounded-[4px] transition-colors ${
                  isSelected
                    ? "bg-[#2D493B]/[0.06] dark:bg-[#2D493B]/20"
                    : "hover:bg-[#F3EADB]/30 dark:hover:bg-zinc-900/40"
                }`}
              >
                {/* Clickable Month Header */}
                <button
                  type="button"
                  onClick={() => setSelectedMonth(m.month)}
                  aria-pressed={isSelected}
                  className={`h-[16px] mb-[3px] text-[10px] font-semibold leading-none text-center w-full rounded-t-[3px] focus:outline-none focus-visible:ring-1 focus-visible:ring-[#FF7F50] ${
                    isSelected
                      ? "text-[#2D493B] dark:text-[#F3EADB] border-b-2 border-[#2D493B] dark:border-[#FF7F50]"
                      : "text-muted-foreground hover:text-[#2D493B] dark:hover:text-[#F3EADB]"
                  }`}
                >
                  {m.label}
                </button>

                {/* Independent Weekly Columns for THIS Month */}
                <div className="flex" style={{ gap: `${layout.intraGap}px` }}>
                  {m.columns.map((col, colIdx) => (
                    <div
                      key={`${m.month}-${colIdx}`}
                      className="flex flex-col"
                      style={{ gap: `${layout.intraGap}px` }}
                    >
                      {col.map((cell) => {
                        if (!cell.date) {
                          return (
                            <span
                              key={`${m.month}-${colIdx}-${cell.dow}`}
                              style={{ width: `${layout.cell}px`, height: `${layout.cell}px` }}
                              aria-hidden
                            />
                          );
                        }
                        const tip = buildTooltipText(cell);
                        return (
                          <button
                            key={cell.date}
                            type="button"
                            data-date={cell.date}
                            data-dow={cell.dow}
                            onClick={() => setSelectedMonth(m.month)}
                            onMouseEnter={() =>
                              setHoveredCell({
                                date: cell.date!,
                                isFuture: cell.isFuture,
                                entry: cell.entry,
                              })
                            }
                            onMouseLeave={() => setHoveredCell(null)}
                            onFocus={() =>
                              setHoveredCell({
                                date: cell.date!,
                                isFuture: cell.isFuture,
                                entry: cell.entry,
                              })
                            }
                            title={tip}
                            aria-label={tip}
                            style={{ width: `${layout.cell}px`, height: `${layout.cell}px` }}
                            className={`rounded-[2px] focus:outline-none transition-colors ${getIntensityClass(
                              cell.entry,
                              maxDailyCount,
                              cell.isFuture
                            )} ${
                              cell.isToday
                                ? "ring-[1.5px] ring-[#FF7F50] ring-offset-[0.5px] ring-offset-background"
                                : ""
                            }`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* Responsive multi-row layout strictly for narrow tablet/mobile/compact drawer */
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {months.map((m) => {
            const isSelected = selectedMonth === m.month;
            return (
              <div
                key={m.month}
                className={`rounded-md p-1.5 transition-colors ${
                  isSelected
                    ? "bg-[#2D493B]/[0.07] dark:bg-[#2D493B]/25 ring-1 ring-[#2D493B]/30"
                    : "bg-[#F3EADB]/15 dark:bg-zinc-900/40"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedMonth(m.month)}
                  className={`w-full text-left text-[10px] font-bold mb-1 ${
                    isSelected
                      ? "text-[#2D493B] dark:text-[#F3EADB] underline decoration-[#FF7F50] decoration-2 underline-offset-2"
                      : "text-muted-foreground"
                  }`}
                >
                  {m.label} {year}
                </button>
                <div className="flex gap-[2px]">
                  {m.columns.map((col, colIdx) => (
                    <div key={`${m.month}-m-${colIdx}`} className="flex flex-col gap-[2px]">
                      {col.map((cell) => {
                        if (!cell.date) {
                          return <span key={`${m.month}-m-${colIdx}-${cell.dow}`} className="h-[10px] w-[10px]" aria-hidden />;
                        }
                        const tip = buildTooltipText(cell);
                        return (
                          <button
                            key={cell.date}
                            type="button"
                            onClick={() => {
                              setSelectedMonth(m.month);
                              setHoveredCell({
                                date: cell.date!,
                                isFuture: cell.isFuture,
                                entry: cell.entry,
                              });
                            }}
                            title={tip}
                            aria-label={tip}
                            className={`h-[10px] w-[10px] rounded-[2px] ${getIntensityClass(
                              cell.entry,
                              maxDailyCount,
                              cell.isFuture
                            )} ${cell.isToday ? "ring-[1.5px] ring-[#FF7F50]" : ""}`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Subtle Hover / Focus Status Readout (inline, zero popup clutter) */}
      <div className="flex flex-wrap items-center justify-between gap-2 min-h-[18px] text-[11px] text-muted-foreground">
        <div>
          <span className="font-semibold text-[#2D493B] dark:text-[#F3EADB]">
            {MONTHS_FULL[selectedMonth - 1]} {year}
          </span>
          <span className="ml-1.5">• Click any month to inspect its activity</span>
        </div>
        {hoveredCell ? (
          <div className="text-[10.5px] text-foreground font-medium">
            {buildTooltipText({
              date: hoveredCell.date,
              dayNum: null,
              dow: 0,
              isToday: hoveredCell.date === todayKey,
              isFuture: hoveredCell.isFuture,
              entry: hoveredCell.entry,
            })}
          </div>
        ) : (
          <div className="sm:hidden flex items-center gap-1 text-[10px]">
            <span>Less</span>
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#F3EADB]/65 dark:bg-zinc-800/80" />
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2D493B]/30" />
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2D493B]/60" />
            <span className="h-2.5 w-2.5 rounded-[2px] bg-[#2D493B]" />
            <span>More</span>
          </div>
        )}
      </div>

      {/* 6 Monthly Statistics in ONE Single Horizontal Row on Desktop */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
        {statCards.map((s) => {
          const Icon = s.icon;
          return (
            <div
              key={s.label}
              className="rounded-md border border-[#2D493B]/15 dark:border-zinc-700/70 bg-[#F3EADB]/25 dark:bg-zinc-900/50 px-2.5 py-2 flex items-center gap-2 min-w-0"
            >
              <Icon
                className={`h-4 w-4 shrink-0 ${
                  s.coral
                    ? "text-[#FF7F50]"
                    : s.accent
                    ? "text-[#2D493B] dark:text-emerald-400"
                    : "text-muted-foreground"
                }`}
              />
              <div className="min-w-0">
                <p
                  className={`text-sm font-bold leading-none ${
                    s.coral
                      ? "text-[#FF7F50]"
                      : s.accent
                      ? "text-[#2D493B] dark:text-emerald-300"
                      : "text-foreground"
                  }`}
                >
                  {isLoading && !payload ? "—" : s.value}
                </p>
                <p className="text-[10px] text-muted-foreground truncate mt-0.5">{s.label}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
