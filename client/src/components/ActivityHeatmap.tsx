"use client";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  Award,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Code2,
  ExternalLink,
  Flame,
  Loader2,
  Target,
  TrendingUp,
  Trophy,
  X,
} from "lucide-react";
import { api } from "@/services/api";
import { getSocket } from "@/services/socket";

export type ActivityView = "month" | "quarter" | "year";
export type ActivityScope = "ALL" | "LAB" | "PRACTICE" | "BATTLE" | "CONTEST";
export type ActivityCellStatus = "SOLVED" | "ATTEMPTED" | "NONE" | "FUTURE";

export interface ActivityHeatmapDay {
  /** YYYY-MM-DD in Asia/Kolkata */
  date: string;
  status?: ActivityCellStatus;
  count: number;
  accepted?: number;
  failed?: number;
  uniqueSolved?: number;
  points?: number;
  languages?: string[];
}

export interface ActivitySubjectOption {
  subjectCode: string;
  subjectName: string;
  section?: string | null;
  group?: string;
}

interface ActivityHeatmapPayload {
  year: number;
  month: number;
  view: ActivityView;
  scope: ActivityScope;
  subjectCode: string | null;
  timezone: string;
  today: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  isLeapYear: boolean;
  uniqueProblemsSolved: number;
  totalAvailableProblems: number;
  pointsEarned: number;
  currentStreak: number;
  longestStreak: number;
  activeDays: number;
  attemptedDays: number;
  totalSubmissions: number;
  totalAccepted: number;
  totalFailed: number;
  acceptanceRate: number;
  maxDailyCount: number;
  availableYears: number[];
  availableSubjects: ActivitySubjectOption[];
  days: ActivityHeatmapDay[];
}

interface ActivityDayDetailsPayload {
  date: string;
  isFuture: boolean;
  status: ActivityCellStatus;
  scope: ActivityScope;
  subjectCode: string | null;
  timezone: string;
  problemsAttempted: number;
  problemsSolved: number;
  acceptedCount: number;
  failedCount: number;
  pointsEarned: number;
  languages: string[];
  problemSummary: Array<{
    problemKey: string;
    title: string;
    scope: Exclude<ActivityScope, "ALL">;
    sourceLabel: string;
    solved: boolean;
    attempts: number;
    bestPoints: number;
    languages: string[];
    latestSubmissionId: string;
    latestAtIst: string;
  }>;
}

export interface ActivityHeatmapProps {
  /**
   * "me" (default when `connected`) loads the authenticated student's calendar.
   * Pass a student registrationNumber or userId for authorized Faculty/HOD views.
   */
  identifier?: string;
  /** Enables direct API fetching with views, filters, and date drill-down. */
  connected?: boolean;
  /** Hides student-only self links when shown inside Faculty/HOD drawer. */
  isStaffView?: boolean;
  /** Default view mode. */
  defaultView?: ActivityView;
  /** Compact padding for slide-over drawers. */
  compact?: boolean;
  /** Optional legacy/fallback props so existing callers continue to work. */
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
const WEEKDAYS_SUN_SAT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000;

const SCOPE_OPTIONS: Array<{ value: ActivityScope; label: string }> = [
  { value: "ALL", label: "All Activity" },
  { value: "LAB", label: "Laboratories" },
  { value: "PRACTICE", label: "Practice" },
  { value: "BATTLE", label: "Battles" },
  { value: "CONTEST", label: "Contests" },
];

function parseUtcDay(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function utcMsToDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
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

function formatReadableDate(dateStr: string): string {
  const ms = parseUtcDay(dateStr);
  return new Date(ms).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
}

function formatLangBadge(lang: string): string {
  if (lang === "CPP") return "C++";
  if (lang === "PYTHON_ML") return "Python ML";
  if (lang === "JAVASCRIPT") return "JS";
  if (lang === "PYTHON") return "Python";
  if (lang === "JAVA") return "Java";
  return lang;
}

interface CalendarCell {
  date: string;
  dayNum: number;
  inRange: boolean;
  isToday: boolean;
  status: ActivityCellStatus;
  entry?: ActivityHeatmapDay;
}

interface CalendarGridModel {
  weeks: CalendarCell[][];
  monthLabels: Array<{ col: number; label: string }>;
  cellSize: number;
  gap: number;
  step: number;
}

function buildCalendarGrid(
  days: ActivityHeatmapDay[],
  startDate: string,
  endDate: string,
  todayKey: string,
  view: ActivityView,
  compact: boolean
): CalendarGridModel {
  const dayMap = new Map<string, ActivityHeatmapDay>();
  for (const d of days) dayMap.set(d.date, d);

  const startMs = parseUtcDay(startDate);
  const endMs = parseUtcDay(endDate);

  // Align columns to Sunday..Saturday (0=Sun..6=Sat)
  const startDow = new Date(startMs).getUTCDay();
  const gridStartMs = startMs - startDow * MS_PER_DAY;
  const endDow = new Date(endMs).getUTCDay();
  const gridEndMs = endMs + (6 - endDow) * MS_PER_DAY;

  const weeks: CalendarCell[][] = [];
  for (let weekMs = gridStartMs; weekMs <= gridEndMs; weekMs += 7 * MS_PER_DAY) {
    const col: CalendarCell[] = [];
    for (let dow = 0; dow < 7; dow++) {
      const ms = weekMs + dow * MS_PER_DAY;
      const date = utcMsToDayKey(ms);
      const inRange = ms >= startMs && ms <= endMs;
      const entry = dayMap.get(date);
      const isFuture = date > todayKey;
      const derivedStatus: ActivityCellStatus = !inRange
        ? "NONE"
        : isFuture
        ? "FUTURE"
        : entry?.status
        ? entry.status
        : (entry?.accepted ?? 0) > 0
        ? "SOLVED"
        : (entry?.count ?? 0) > 0
        ? "ATTEMPTED"
        : "NONE";

      col.push({
        date,
        dayNum: Number(date.slice(8, 10)),
        inRange,
        isToday: inRange && date === todayKey,
        status: derivedStatus,
        entry,
      });
    }
    weeks.push(col);
  }

  const cellSize = compact
    ? view === "month"
      ? 38
      : view === "quarter"
      ? 28
      : 24
    : view === "month"
    ? 48
    : view === "quarter"
    ? 34
    : 26;
  const gap = view === "month" ? 6 : 4;
  const step = cellSize + gap;

  // Place month labels above the first column containing a day of that month,
  // enforcing a minimum pixel gap so labels can NEVER overlap.
  const monthLabels: Array<{ col: number; label: string }> = [];
  const seenMonths = new Set<string>();
  let lastLabelLeft = -999;

  weeks.forEach((col, colIdx) => {
    for (const cell of col) {
      if (!cell.inRange) continue;
      const ym = cell.date.slice(0, 7);
      if (seenMonths.has(ym)) continue;
      if (cell.date.endsWith("-01") || colIdx === 0) {
        const left = colIdx * step;
        if (left - lastLabelLeft >= 34) {
          seenMonths.add(ym);
          monthLabels.push({
            col: colIdx,
            label: MONTHS_SHORT[Number(ym.slice(5, 7)) - 1],
          });
          lastLabelLeft = left;
        }
      }
    }
  });

  return { weeks, monthLabels, cellSize, gap, step };
}

function getPeriodTitle(view: ActivityView, year: number, month: number): string {
  if (view === "month") return `${MONTHS_FULL[month - 1]} ${year}`;
  if (view === "quarter") {
    const q = Math.floor((month - 1) / 3) + 1;
    const mStart = (q - 1) * 3;
    return `Q${q} ${year} (${MONTHS_SHORT[mStart]}–${MONTHS_SHORT[mStart + 2]})`;
  }
  return `${year} Calendar`;
}

function getScopeLabel(scope: ActivityScope, subjectCode: string | null): string {
  if (subjectCode && (scope === "LAB" || scope === "ALL")) {
    return `${subjectCode} Lab`;
  }
  const found = SCOPE_OPTIONS.find((s) => s.value === scope);
  return found?.label || "All Activity";
}

function buildFallbackPayload(props: ActivityHeatmapProps): ActivityHeatmapPayload {
  const today = istTodayParts();
  const days = props.data || [];
  const startDate = days.length > 0 ? days[0].date : `${today.year}-01-01`;
  const endDate = days.length > 0 ? days[days.length - 1].date : `${today.year}-12-31`;
  const totalSubmissions = props.totalSubmissions ?? 0;
  const totalAccepted = props.totalAccepted ?? 0;
  return {
    year: today.year,
    month: today.month,
    view: "year",
    scope: "ALL",
    subjectCode: null,
    timezone: "Asia/Kolkata",
    today: today.key,
    startDate,
    endDate,
    totalDays: days.length,
    isLeapYear: (today.year % 4 === 0 && today.year % 100 !== 0) || today.year % 400 === 0,
    uniqueProblemsSolved: days.reduce((acc, d) => acc + (d.uniqueSolved ?? 0), 0),
    totalAvailableProblems: 0,
    pointsEarned: 0,
    currentStreak: props.currentStreak ?? 0,
    longestStreak: props.longestStreak ?? 0,
    activeDays: props.activeDays ?? 0,
    attemptedDays: days.filter((d) => d.count > 0).length,
    totalSubmissions,
    totalAccepted,
    totalFailed: Math.max(0, totalSubmissions - totalAccepted),
    acceptanceRate:
      totalSubmissions > 0 ? Math.round((totalAccepted / totalSubmissions) * 1000) / 10 : 0,
    maxDailyCount: days.reduce((m, d) => Math.max(m, d.count), 0),
    availableYears: [today.year - 1, today.year],
    availableSubjects: [],
    days,
  };
}

export function ActivityHeatmap(props: ActivityHeatmapProps) {
  const {
    identifier = "me",
    connected = true,
    isStaffView = false,
    defaultView = "year",
    compact = false,
    onStreakChange,
  } = props;

  const queryClient = useQueryClient();
  const today = useMemo(() => istTodayParts(), []);

  const [view, setView] = useState<ActivityView>(defaultView);
  const [year, setYear] = useState<number>(today.year);
  const [month, setMonth] = useState<number>(today.month);
  const [scope, setScope] = useState<ActivityScope>("ALL");
  const [subjectCode, setSubjectCode] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const isSelf = !identifier || identifier.toLowerCase() === "me";
  const heatmapEndpoint = isSelf
    ? "/portal/student/activity-heatmap"
    : `/portal/students/${encodeURIComponent(identifier)}/activity-heatmap`;
  const dayEndpoint = isSelf
    ? "/portal/student/activity-heatmap/day"
    : `/portal/students/${encodeURIComponent(identifier)}/activity-heatmap/day`;

  // Reset selected day when filter/range changes
  useEffect(() => {
    setSelectedDate(null);
  }, [identifier, view, year, month, scope, subjectCode]);

  const {
    data: fetchedData,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useQuery<ActivityHeatmapPayload>({
    queryKey: ["activity-heatmap", identifier, view, year, month, scope, subjectCode || "ALL"],
    queryFn: async () => {
      const res = await api.get(heatmapEndpoint, {
        params: {
          view,
          year,
          month,
          scope,
          ...(subjectCode ? { subjectCode } : {}),
        },
      });
      return res.data.data;
    },
    enabled: connected && Boolean(identifier),
    staleTime: 20_000,
  });

  // Notify parent dashboard hero when streak updates
  useEffect(() => {
    if (fetchedData && onStreakChange) {
      onStreakChange(fetchedData.currentStreak);
    }
  }, [fetchedData, onStreakChange]);

  // Real-time calendar refresh when a genuine submission finishes
  useEffect(() => {
    if (!connected || !isSelf) return;
    const socket = getSocket();
    if (!socket) return;
    const handleUpdate = () => {
      void queryClient.invalidateQueries({ queryKey: ["activity-heatmap"] });
      void queryClient.invalidateQueries({ queryKey: ["activity-heatmap-day"] });
    };
    socket.on("activity:updated", handleUpdate);
    socket.on("submission:accepted", handleUpdate);
    return () => {
      socket.off("activity:updated", handleUpdate);
      socket.off("submission:accepted", handleUpdate);
    };
  }, [connected, isSelf, queryClient]);

  // Date-wise drill-down query
  const {
    data: dayDetails,
    isLoading: isDayLoading,
    isError: isDayError,
  } = useQuery<ActivityDayDetailsPayload>({
    queryKey: ["activity-heatmap-day", identifier, selectedDate, scope, subjectCode || "ALL"],
    queryFn: async () => {
      const res = await api.get(dayEndpoint, {
        params: {
          date: selectedDate,
          scope,
          ...(subjectCode ? { subjectCode } : {}),
        },
      });
      return res.data.data;
    },
    enabled: connected && Boolean(selectedDate),
    staleTime: 15_000,
  });

  const payload = connected && fetchedData ? fetchedData : buildFallbackPayload(props);

  const grid = useMemo(
    () =>
      buildCalendarGrid(
        payload.days || [],
        payload.startDate,
        payload.endDate,
        payload.today || today.key,
        view,
        compact
      ),
    [payload.days, payload.startDate, payload.endDate, payload.today, today.key, view, compact]
  );

  const handlePrev = () => {
    if (view === "month") {
      if (month === 1) {
        setYear((y) => y - 1);
        setMonth(12);
      } else {
        setMonth((m) => m - 1);
      }
    } else if (view === "quarter") {
      const qStart = Math.floor((month - 1) / 3) * 3 + 1;
      if (qStart === 1) {
        setYear((y) => y - 1);
        setMonth(10);
      } else {
        setMonth(qStart - 3);
      }
    } else {
      setYear((y) => y - 1);
    }
  };

  const handleNext = () => {
    if (year > today.year) return;
    if (view === "month") {
      if (year === today.year && month >= today.month) return;
      if (month === 12) {
        setYear((y) => y + 1);
        setMonth(1);
      } else {
        setMonth((m) => m + 1);
      }
    } else if (view === "quarter") {
      const qStart = Math.floor((month - 1) / 3) * 3 + 1;
      const currentQStart = Math.floor((today.month - 1) / 3) * 3 + 1;
      if (year === today.year && qStart >= currentQStart) return;
      if (qStart === 10) {
        setYear((y) => y + 1);
        setMonth(1);
      } else {
        setMonth(qStart + 3);
      }
    } else {
      if (year >= today.year) return;
      setYear((y) => y + 1);
    }
  };

  const canGoNext = useMemo(() => {
    if (view === "month") return !(year === today.year && month >= today.month);
    if (view === "quarter") {
      const qStart = Math.floor((month - 1) / 3) * 3 + 1;
      const currentQStart = Math.floor((today.month - 1) / 3) * 3 + 1;
      return !(year === today.year && qStart >= currentQStart);
    }
    return year < today.year;
  }, [view, year, month, today.year, today.month]);

  const yearOptions = useMemo(() => {
    const set = new Set<number>(payload.availableYears || []);
    set.add(today.year);
    set.add(year);
    return Array.from(set).sort((a, b) => b - a);
  }, [payload.availableYears, today.year, year]);

  const scopeBadgeLabel = getScopeLabel(scope, subjectCode);

  const summaryCards = [
    {
      label: "Unique Solved",
      value:
        payload.totalAvailableProblems > 0
          ? `${payload.uniqueProblemsSolved} / ${payload.totalAvailableProblems}`
          : String(payload.uniqueProblemsSolved),
      icon: CheckCircle2,
      accent: true,
    },
    {
      label: "Points Earned",
      value: String(payload.pointsEarned),
      icon: Award,
    },
    {
      label: "Current Streak",
      value: `${payload.currentStreak}d`,
      icon: Flame,
      coral: payload.currentStreak > 0,
    },
    {
      label: "Longest Streak",
      value: `${payload.longestStreak}d`,
      icon: Trophy,
    },
    {
      label: "Active Days",
      value: String(payload.activeDays),
      icon: CalendarDays,
      sub: `${payload.attemptedDays} with attempts`,
    },
    {
      label: "Total Submissions",
      value: String(payload.totalSubmissions),
      icon: Code2,
      sub: `${payload.totalAccepted} accepted`,
    },
    {
      label: "Acceptance Rate",
      value: `${payload.acceptanceRate}%`,
      icon: TrendingUp,
    },
    {
      label: "Active Scope",
      value: scopeBadgeLabel,
      icon: Target,
      isBadge: true,
    },
  ];

  return (
    <div className="space-y-4">
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <h2 className="font-['Quicksand',sans-serif] text-base font-bold tracking-tight text-[#2D493B] dark:text-[#F3EADB]">
              Coding Activity Calendar
            </h2>
            {isFetching && !isLoading && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FF7F50]" />
            )}
          </div>
          <p className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-1.5">
            <span>{getPeriodTitle(view, year, month)}</span>
            <span>•</span>
            <span>Asia/Kolkata (IST)</span>
            {payload.isLeapYear && view === "year" && (
              <>
                <span>•</span>
                <span className="text-[#2D493B] dark:text-emerald-300 font-medium">
                  Leap year (366 days)
                </span>
              </>
            )}
          </p>
        </div>

        {/* View switcher + navigation + year selector */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#2D493B]/20 dark:border-zinc-700 bg-[#F3EADB]/40 dark:bg-zinc-900 p-0.5">
            {(["month", "quarter", "year"] as ActivityView[]).map((v) => {
              const active = view === v;
              return (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors ${
                    active
                      ? "bg-[#2D493B] text-white shadow-sm"
                      : "text-[#2D493B]/75 dark:text-zinc-300 hover:bg-[#2D493B]/10 dark:hover:bg-zinc-800"
                  }`}
                >
                  {v === "month" ? "Monthly" : v === "quarter" ? "Quarterly" : "Yearly"}
                </button>
              );
            })}
          </div>

          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={handlePrev}
              aria-label="Previous period"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#2D493B]/20 dark:border-zinc-700 bg-background hover:bg-[#F3EADB]/60 dark:hover:bg-zinc-800 text-[#2D493B] dark:text-zinc-200 transition-colors"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>

            <select
              aria-label="Select year"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="h-7 rounded-md border border-[#2D493B]/20 dark:border-zinc-700 bg-background px-2 text-xs font-semibold text-[#2D493B] dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#FF7F50]/40"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleNext}
              disabled={!canGoNext}
              aria-label="Next period"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#2D493B]/20 dark:border-zinc-700 bg-background hover:bg-[#F3EADB]/60 dark:hover:bg-zinc-800 text-[#2D493B] dark:text-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scope & Subject filters */}
      {connected && (
        <div className="flex flex-wrap items-center gap-1.5">
          {SCOPE_OPTIONS.map((opt) => {
            const active = scope === opt.value && !(opt.value === "LAB" && subjectCode);
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setScope(opt.value);
                  if (opt.value !== "LAB") setSubjectCode(null);
                  else setSubjectCode(null);
                }}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                  active
                    ? "border-[#2D493B] bg-[#2D493B] text-white"
                    : "border-[#2D493B]/20 dark:border-zinc-700 bg-background text-[#2D493B]/80 dark:text-zinc-300 hover:border-[#2D493B]/50 hover:bg-[#F3EADB]/50 dark:hover:bg-zinc-800"
                }`}
              >
                {opt.label}
              </button>
            );
          })}

          {payload.availableSubjects.length > 0 && (
            <>
              <span className="mx-1 h-4 w-px bg-border" aria-hidden />
              {payload.availableSubjects.map((sub) => {
                const active = subjectCode === sub.subjectCode.toUpperCase();
                return (
                  <button
                    key={sub.subjectCode}
                    type="button"
                    onClick={() => {
                      if (active) {
                        setSubjectCode(null);
                      } else {
                        setScope("LAB");
                        setSubjectCode(sub.subjectCode.toUpperCase());
                      }
                    }}
                    title={sub.subjectName}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-colors ${
                      active
                        ? "border-[#FF7F50] bg-[#FF7F50] text-white"
                        : "border-[#FF7F50]/35 bg-[#FF7F50]/5 text-[#2D493B] dark:text-[#F3EADB] hover:bg-[#FF7F50]/15"
                    }`}
                  >
                    {sub.subjectCode}
                  </button>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* 8 Summary Metric Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {summaryCards.map((card) => {
          const Icon = card.icon;
          return (
            <div
              key={card.label}
              className="rounded-lg border border-[#2D493B]/15 dark:border-zinc-700/80 bg-[#F3EADB]/30 dark:bg-zinc-900/60 px-3 py-2.5 space-y-1"
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <span className="truncate">{card.label}</span>
                <Icon
                  className={`h-3.5 w-3.5 shrink-0 ${
                    card.coral
                      ? "text-[#FF7F50]"
                      : card.accent
                      ? "text-[#2D493B] dark:text-emerald-400"
                      : "text-muted-foreground"
                  }`}
                />
              </div>
              {card.isBadge ? (
                <div className="pt-0.5">
                  <span className="inline-flex items-center rounded-full bg-[#2D493B]/10 dark:bg-[#2D493B]/40 px-2 py-0.5 text-xs font-bold text-[#2D493B] dark:text-emerald-200">
                    {card.value}
                  </span>
                </div>
              ) : (
                <p
                  className={`text-base sm:text-lg font-bold leading-tight ${
                    card.coral
                      ? "text-[#FF7F50]"
                      : card.accent
                      ? "text-[#2D493B] dark:text-emerald-300"
                      : "text-foreground"
                  }`}
                >
                  {card.value}
                </p>
              )}
              {card.sub && <p className="text-[10px] text-muted-foreground truncate">{card.sub}</p>}
            </div>
          );
        })}
      </div>

      {/* Error state */}
      {isError && (
        <div className="rounded-lg border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-800 px-3 py-2 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
          <span>Could not load coding activity calendar.</span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="font-semibold underline hover:no-underline"
          >
            Retry
          </button>
        </div>
      )}

      {/* Calendar grid (Sun..Sat rows, horizontal weeks, sticky weekday column) */}
      <div className="rounded-xl border border-[#2D493B]/15 dark:border-zinc-700/80 bg-white dark:bg-zinc-950/70 p-3">
        {isLoading && !fetchedData ? (
          <div className="h-[220px] flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-[#2D493B]" />
            Loading calendar activity…
          </div>
        ) : (
          <div className="overflow-x-auto pb-2">
            <div className="inline-flex min-w-max items-start">
              {/* Sticky weekday labels (Sun -> Sat) */}
              <div
                className="sticky left-0 z-10 flex flex-col pr-2 bg-white dark:bg-zinc-950/95 shrink-0"
                style={{
                  gap: `${grid.gap}px`,
                  paddingTop: "22px",
                }}
              >
                {WEEKDAYS_SUN_SAT.map((day) => (
                  <span
                    key={day}
                    className="flex items-center justify-end text-[10px] font-semibold text-[#2D493B]/75 dark:text-zinc-400 select-none w-7"
                    style={{ height: `${grid.cellSize}px` }}
                  >
                    {day}
                  </span>
                ))}
              </div>

              {/* Weeks matrix with non-overlapping month labels */}
              <div className="shrink-0">
                {/* Month labels strip */}
                <div
                  className="relative h-[18px] mb-1"
                  style={{ width: `${grid.weeks.length * grid.step - grid.gap}px` }}
                >
                  {grid.monthLabels.map((m) => (
                    <span
                      key={`${m.label}-${m.col}`}
                      className="absolute top-0 text-[11px] font-bold leading-[18px] text-[#2D493B] dark:text-[#F3EADB] select-none"
                      style={{ left: `${m.col * grid.step}px` }}
                    >
                      {m.label}
                    </span>
                  ))}
                </div>

                {/* 7 weekday rows (Sun=0 .. Sat=6) */}
                <div className="flex flex-col" style={{ gap: `${grid.gap}px` }}>
                  {WEEKDAYS_SUN_SAT.map((wd, rowIdx) => (
                    <div key={wd} className="flex" style={{ gap: `${grid.gap}px` }}>
                      {grid.weeks.map((week, colIdx) => {
                        const cell = week[rowIdx];
                        if (!cell.inRange) {
                          return (
                            <div
                              key={`${colIdx}-${cell.date}`}
                              style={{
                                width: `${grid.cellSize}px`,
                                height: `${grid.cellSize}px`,
                              }}
                              aria-hidden
                            />
                          );
                        }

                        const isSelected = selectedDate === cell.date;
                        const isFuture = cell.status === "FUTURE";
                        const isSolved = cell.status === "SOLVED";
                        const isAttempted = cell.status === "ATTEMPTED";

                        const baseStyle = isFuture
                          ? "bg-muted/35 dark:bg-zinc-900/30 border border-dashed border-border/70 text-muted-foreground/50 cursor-not-allowed opacity-60"
                          : isSolved
                          ? "bg-[#2D493B] border border-[#2D493B] text-white hover:bg-[#233b2f] cursor-pointer"
                          : isAttempted
                          ? "bg-amber-50/70 dark:bg-amber-950/25 border border-amber-400/70 dark:border-amber-600/60 text-[#2D493B] dark:text-amber-100 hover:bg-amber-100/80 dark:hover:bg-amber-900/35 cursor-pointer"
                          : "bg-[#F3EADB]/35 dark:bg-zinc-900/50 border border-[#2D493B]/15 dark:border-zinc-700/80 text-[#2D493B]/75 dark:text-zinc-300 hover:border-[#2D493B]/45 hover:bg-[#F3EADB]/70 dark:hover:bg-zinc-800 cursor-pointer";

                        const ringClass = cell.isToday
                          ? "ring-2 ring-[#FF7F50] ring-offset-1 ring-offset-white dark:ring-offset-zinc-950"
                          : isSelected
                          ? "ring-2 ring-[#2D493B] dark:ring-[#FF7F50] ring-offset-1 ring-offset-white dark:ring-offset-zinc-950"
                          : "";

                        const titleText = isFuture
                          ? `${cell.date} (Future date)`
                          : isSolved
                          ? `${cell.date}: Solved (${cell.entry?.uniqueSolved ?? 0} unique, ${cell.entry?.accepted ?? 0} accepted)`
                          : isAttempted
                          ? `${cell.date}: Attempted (${cell.entry?.count ?? 0} submission${(cell.entry?.count ?? 0) === 1 ? "" : "s"}, 0 accepted)`
                          : `${cell.date}: No activity`;

                        return (
                          <button
                            key={`${colIdx}-${cell.date}`}
                            type="button"
                            disabled={isFuture}
                            onClick={() => {
                              if (isFuture) return;
                              setSelectedDate((prev) => (prev === cell.date ? null : cell.date));
                            }}
                            title={titleText}
                            aria-label={titleText}
                            aria-pressed={isSelected}
                            className={`relative rounded-md flex flex-col items-center justify-center transition-all select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF7F50] ${baseStyle} ${ringClass}`}
                            style={{
                              width: `${grid.cellSize}px`,
                              height: `${grid.cellSize}px`,
                            }}
                          >
                            <span
                              className={`font-semibold leading-none ${
                                view === "month"
                                  ? "text-xs"
                                  : view === "quarter"
                                  ? "text-[11px]"
                                  : "text-[9px]"
                              }`}
                            >
                              {cell.dayNum}
                            </span>

                            {isSolved && (
                              <Check
                                className={`stroke-[3] text-emerald-200 ${
                                  view === "month"
                                    ? "h-3.5 w-3.5 mt-0.5"
                                    : view === "quarter"
                                    ? "h-2.5 w-2.5 mt-0.5"
                                    : "h-2 w-2 mt-[1px]"
                                }`}
                                aria-hidden
                              />
                            )}

                            {isAttempted && (
                              <span
                                className={`rounded-full bg-amber-500 ${
                                  view === "month"
                                    ? "h-2 w-2 mt-1"
                                    : "h-1.5 w-1.5 mt-[2px]"
                                }`}
                                aria-hidden
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded bg-[#2D493B] text-emerald-200">
              <Check className="h-2.5 w-2.5 stroke-[3]" />
            </span>
            <span>Solved (≥1 accepted)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded border border-amber-400/70 bg-amber-50 dark:bg-amber-950/30">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
            </span>
            <span>Attempted</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-4 w-4 rounded border border-[#2D493B]/20 dark:border-zinc-700 bg-[#F3EADB]/40 dark:bg-zinc-900" />
            <span>No Activity</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-4 w-4 rounded border border-[#2D493B]/20 ring-2 ring-[#FF7F50] bg-white dark:bg-zinc-900" />
            <span>Today</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-4 w-4 rounded border border-dashed border-border bg-muted/40 opacity-60" />
            <span>Future</span>
          </span>
        </div>

        <span className="text-[10px]">
          Click any date for details • Streaks count qualifying accepted days
        </span>
      </div>

      {/* Selected Date Drill-Down Details Card */}
      {selectedDate && (
        <div className="rounded-xl border border-[#2D493B]/20 dark:border-zinc-700 bg-[#F3EADB]/25 dark:bg-zinc-900/70 p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-['Quicksand',sans-serif] text-sm font-bold text-[#2D493B] dark:text-[#F3EADB]">
                  {formatReadableDate(selectedDate)}
                </h3>
                {dayDetails && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      dayDetails.status === "SOLVED"
                        ? "bg-[#2D493B] text-white"
                        : dayDetails.status === "ATTEMPTED"
                        ? "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200"
                        : "bg-muted text-muted-foreground"
                    }`}
                  >
                    {dayDetails.status === "SOLVED"
                      ? "Solved"
                      : dayDetails.status === "ATTEMPTED"
                      ? "Attempted"
                      : "No Activity"}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {selectedDate} • Asia/Kolkata • Scope: {scopeBadgeLabel}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {!isStaffView && isSelf && (
                <Link
                  to="/student/submissions"
                  className="inline-flex items-center gap-1 rounded-md border border-[#2D493B]/25 bg-background px-2.5 py-1 text-[11px] font-semibold text-[#2D493B] dark:text-[#F3EADB] hover:bg-[#F3EADB]/60 dark:hover:bg-zinc-800"
                >
                  View History
                  <ExternalLink className="h-3 w-3" />
                </Link>
              )}
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                aria-label="Close day details"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-background hover:bg-muted"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {isDayLoading ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Loading submissions for {selectedDate}…
            </div>
          ) : isDayError ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              Could not load activity details for this date.
            </p>
          ) : !dayDetails || dayDetails.problemSummary.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2">
              No genuine submissions recorded on {selectedDate} in the selected scope.
              (Dry runs and infrastructure errors are excluded.)
            </p>
          ) : (
            <>
              {/* Day KPI strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="rounded-md border border-border bg-background px-2.5 py-1.5">
                  <div className="text-[10px] text-muted-foreground uppercase">Attempted</div>
                  <div className="text-sm font-bold">{dayDetails.problemsAttempted}</div>
                </div>
                <div className="rounded-md border border-border bg-background px-2.5 py-1.5">
                  <div className="text-[10px] text-muted-foreground uppercase">Solved</div>
                  <div className="text-sm font-bold text-[#2D493B] dark:text-emerald-300">
                    {dayDetails.problemsSolved}
                  </div>
                </div>
                <div className="rounded-md border border-border bg-background px-2.5 py-1.5">
                  <div className="text-[10px] text-muted-foreground uppercase">Accepted / Failed</div>
                  <div className="text-sm font-bold">
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {dayDetails.acceptedCount}
                    </span>
                    <span className="text-muted-foreground"> / </span>
                    <span className="text-amber-700 dark:text-amber-400">
                      {dayDetails.failedCount}
                    </span>
                  </div>
                </div>
                <div className="rounded-md border border-border bg-background px-2.5 py-1.5">
                  <div className="text-[10px] text-muted-foreground uppercase">Points Earned</div>
                  <div className="text-sm font-bold">{dayDetails.pointsEarned}</div>
                </div>
                <div className="rounded-md border border-border bg-background px-2.5 py-1.5 col-span-2 sm:col-span-1">
                  <div className="text-[10px] text-muted-foreground uppercase">Languages</div>
                  <div className="flex flex-wrap gap-1 mt-0.5">
                    {dayDetails.languages.map((l) => (
                      <span
                        key={l}
                        className="rounded bg-[#2D493B]/10 dark:bg-zinc-800 px-1.5 py-0.5 text-[10px] font-semibold text-[#2D493B] dark:text-zinc-200"
                      >
                        {formatLangBadge(l)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              {/* Problem breakdown list */}
              <div className="divide-y divide-border rounded-lg border border-border bg-background overflow-hidden">
                {dayDetails.problemSummary.map((prob) => (
                  <div
                    key={prob.problemKey}
                    className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ${
                            prob.solved
                              ? "bg-[#2D493B] text-white"
                              : "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300"
                          }`}
                        >
                          {prob.solved ? (
                            <Check className="h-2.5 w-2.5 stroke-[3]" />
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                          )}
                        </span>
                        <span className="font-semibold text-foreground truncate">{prob.title}</span>
                        <span className="rounded bg-[#FF7F50]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#c2542b] dark:text-[#FF7F50]">
                          {prob.sourceLabel}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground pl-5">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-2.5 w-2.5" />
                          {prob.latestAtIst}
                        </span>
                        <span>•</span>
                        <span>
                          {prob.attempts} attempt{prob.attempts === 1 ? "" : "s"}
                        </span>
                        <span>•</span>
                        <span>{prob.languages.map(formatLangBadge).join(", ")}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {prob.bestPoints > 0 && (
                        <span className="rounded-full bg-[#2D493B]/10 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-bold text-[#2D493B] dark:text-emerald-300">
                          +{prob.bestPoints} pts
                        </span>
                      )}
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          prob.solved
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                            : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                        }`}
                      >
                        {prob.solved ? "Solved" : "Attempted"}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
