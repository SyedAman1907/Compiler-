import { Suspense, useEffect, useMemo, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { InstitutionalHeader } from "@/components/InstitutionalHeader";
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  Bookmark,
  BookOpen,
  CalendarCheck,
  ChevronDown,
  ClipboardList,
  Code2,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Terminal,
  Trophy,
  Upload,
  User,
  Users,
  X,
  Zap,
  Plus,
  History,
  Target,
  GitBranch,
} from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/utils";
import { api } from "@/services/api";
import { useAuthStore } from "@/stores/authStore";
import { useThemeStore } from "@/stores/themeStore";
import { useBattleUiStore } from "@/stores/battleUiStore";
import { Breadcrumb, type BreadcrumbItem } from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { RouteLoadingFallback } from "@/components/skeletons/Skeletons";
import { StudentFeedbackModal } from "@/components/StudentFeedbackModal";
import { ForcePasswordChangeModal } from "@/components/ForcePasswordChangeModal";

interface NavItem {
  label: string;
  href: string;
  icon: React.ElementType;
  /** Optional nested entries rendered indented beneath this item. */
  children?: NavItem[];
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

const STUDENT_NAV: NavGroup[] = [
  {
    title: "Workspace",
    items: [
      { label: "Dashboard", href: "/student/dashboard", icon: LayoutDashboard },
      { label: "My Laboratories", href: "/student/labs", icon: FlaskConical },
      { label: "Laboratory Records", href: "/student/labs#records", icon: FileText },
      { label: "Practice Problems", href: "/student/practice", icon: BookOpen },
      { label: "Compiler", href: "/student/compiler", icon: Terminal },
    ],
  },
  {
    title: "Competitions",
    items: [
      { label: "Coding Contests", href: "/student/contests", icon: Trophy },
      {
        label: "Coding Battles",
        href: "/student/battles",
        icon: Zap,
        children: [
          { label: "Create Battle", href: "/student/battles/create", icon: Plus },
          { label: "Join Team", href: "/student/battles/join", icon: Users },
          { label: "Active Battle", href: "/student/battles/active", icon: Activity },
          { label: "Battle History", href: "/student/battle-history", icon: History },
          { label: "Battle Leaderboard", href: "/student/battles/leaderboard", icon: BarChart3 },
          { label: "My Statistics", href: "/student/rating-leaderboard", icon: Target },
        ],
      },
      { label: "Leaderboard", href: "/student/leaderboard", icon: BarChart3 },
      { label: "Placement Leaderboard", href: "/student/placement-leaderboard", icon: Trophy },
    ],
  },
  {
    title: "Community",
    items: [
      { label: "Community", href: "/discussions", icon: MessageSquare },
      { label: "Contributions", href: "/student/contributions", icon: Award },
      { label: "Contribute Question", href: "/student/contribute-question", icon: Plus },
      { label: "My Discussions", href: "/discussions/mine", icon: FileText },
      { label: "My Bookmarks", href: "/discussions/bookmarks", icon: Bookmark },
    ],
  },
  {
    title: "Academics",
    items: [
      { label: "Attendance", href: "/student/attendance", icon: CalendarCheck },
      { label: "Internal Marks", href: "/student/internal-marks", icon: ClipboardList },
      { label: "Reports", href: "/student/performance", icon: Activity },
      { label: "Feedback", href: "/student/feedback", icon: MessageSquare },
      { label: "Help & Support", href: "/notifications", icon: Bell },
      { label: "My Profile", href: "/student/profile", icon: User },
    ],
  },
];

const FACULTY_NAV: NavGroup[] = [
  {
    title: "Teaching",
    items: [
      { label: "Dashboard", href: "/faculty/dashboard", icon: LayoutDashboard },
      { label: "Lab Sessions", href: "/faculty/labs", icon: FlaskConical },
      { label: "Question Bank", href: "/faculty/questions", icon: Code2 },
      { label: "Contribute Question", href: "/faculty/contribute-question", icon: Plus },
      { label: "My Students", href: "/faculty/students", icon: Users },
      { label: "Student Mapping", href: "/faculty/mapping", icon: Upload },
    ],
  },
  {
    title: "Assessment",
    items: [
      { label: "Live Labs", href: "/faculty/live-labs", icon: Activity },
      { label: "Internal Marks", href: "/faculty/internal-marks", icon: ClipboardList },
      { label: "Submissions", href: "/faculty/submissions", icon: FileSpreadsheet },
      { label: "Laboratory Records", href: "/faculty/lab-records", icon: FileText },
      { label: "Attendance", href: "/faculty/attendance", icon: CalendarCheck },
      { label: "Marks", href: "/faculty/marks", icon: Award },
      { label: "Violations", href: "/faculty/violations", icon: ShieldAlert },
      { label: "Feedback", href: "/faculty/feedback", icon: FileText },
    ],
  },
  {
    title: "Collaboration & Reports",
    items: [
      { label: "Discussions", href: "/discussions", icon: MessageSquare },
      { label: "Leaderboard", href: "/faculty/leaderboard", icon: BarChart3 },
      { label: "Placement Leaderboard", href: "/faculty/placement-leaderboard", icon: Trophy },
      { label: "Reports", href: "/faculty/reports", icon: FileSpreadsheet },
      { label: "Notifications", href: "/notifications", icon: Bell },
    ],
  },
];

const ADMIN_NAV: NavGroup[] = [
  {
    title: "Dashboard",
    items: [
      { label: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard },
    ],
  },
  {
    title: "Academic Management",
    items: [
      { label: "Search Student", href: "/admin/students", icon: Users },
      { label: "Credential Import", href: "/admin/credential-import", icon: Upload },
      { label: "Faculty Management", href: "/admin/faculty", icon: GraduationCap },
      { label: "Academic Config", href: "/admin/academic", icon: BookOpen },
      { label: "Lab Allocations", href: "/admin/student-allocations", icon: FlaskConical },
      { label: "Faculty Mapping", href: "/admin/mapping", icon: Upload },
    ],
  },
  {
    title: "Laboratory Management",
    items: [
      { label: "Live Labs", href: "/admin/live-labs", icon: Activity },
      { label: "Attendance", href: "/admin/attendance", icon: CalendarCheck },
      { label: "Laboratory Records", href: "/admin/lab-records", icon: FileText },
      { label: "Student Submissions", href: "/admin/submissions", icon: Code2 },
      { label: "Question Bank", href: "/admin/questions", icon: BookOpen },
      { label: "Feedback", href: "/admin/feedback", icon: MessageSquare },
    ],
  },
  {
    title: "Marks Management",
    items: [
      { label: "Marks Hub", href: "/admin/marks", icon: ClipboardList },
      { label: "Internal Assessment", href: "/admin/internal-marks", icon: Award },
    ],
  },
  {
    title: "Academic Intelligence",
    items: [
      { label: "Department Overview", href: "/admin/academic-intelligence/overview", icon: BarChart3 },
      { label: "Faculty Analytics", href: "/admin/academic-intelligence/faculty", icon: GraduationCap },
      { label: "Subject Analytics", href: "/admin/academic-intelligence/subjects", icon: FlaskConical },
      { label: "Student Analytics", href: "/admin/academic-intelligence/students", icon: Users },
      { label: "Section Comparison", href: "/admin/academic-intelligence/sections", icon: GitBranch },
      { label: "Laboratory Analytics", href: "/admin/academic-intelligence/laboratories", icon: Activity },
      { label: "Language Analytics", href: "/admin/language-analytics", icon: Code2 },
      { label: "Support Alerts", href: "/admin/academic-intelligence/alerts", icon: ShieldAlert },
    ],
  },
  {
    title: "Coding & Competitions",
    items: [
      { label: "Contests", href: "/admin/contests", icon: Trophy },
      { label: "Coding Battles", href: "/admin/battles", icon: Zap },
      { label: "Leaderboard", href: "/admin/leaderboard", icon: BarChart3 },
      { label: "Placement Leaderboard", href: "/admin/placement-leaderboard", icon: Trophy },
      { label: "Discussions", href: "/discussions", icon: MessageSquare },
      { label: "Compiler Engine", href: "/admin/compiler-monitoring", icon: Code2 },
    ],
  },
  {
    title: "Reports & Security",
    items: [
      { label: "Reports", href: "/admin/reports", icon: FileSpreadsheet },
      { label: "Violations", href: "/admin/violations", icon: ShieldAlert },
      { label: "Moderation", href: "/admin/moderation", icon: ShieldCheck },
      { label: "Audit Logs", href: "/admin/audit-logs", icon: FileText },
      { label: "System Health", href: "/admin/system-health", icon: Activity },
      { label: "Notifications", href: "/notifications", icon: Bell },
    ],
  },
  {
    title: "Settings",
    items: [
      { label: "System Settings", href: "/admin/settings", icon: Settings },
    ],
  },
];

function getNavForRole(role?: string): NavGroup[] {
  const upper = String(role || "STUDENT").toUpperCase();
  if (upper === "ADMIN" || upper === "SUPER_ADMIN") return ADMIN_NAV;
  if (upper === "FACULTY") return FACULTY_NAV;
  return STUDENT_NAV;
}

function buildBreadcrumbs(pathname: string, role?: string): BreadcrumbItem[] {
  const segments = pathname.split("/").filter(Boolean);
  const rootHref =
    role === "ADMIN" || role === "SUPER_ADMIN"
      ? "/admin/dashboard"
      : role === "FACULTY"
      ? "/faculty/dashboard"
      : "/student/dashboard";

  const items: BreadcrumbItem[] = [{ label: "RGMCSE", href: rootHref }];
  let acc = "";
  segments.forEach((seg, idx) => {
    acc += `/${seg}`;
    const label = seg
      .replace(/-/g, " ")
      .replace(/\b\w/g, (c) => c.toUpperCase());
    items.push({
      label,
      href: idx < segments.length - 1 ? acc : undefined,
    });
  });
  return items;
}

export function AppShell() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem("rgmcse_nav_accordion_v1");
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user, student, clearAuth } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();
  const isProtectedBattleActive = useBattleUiStore((s) => s.isProtectedBattleActive);

  const navGroups = useMemo(() => getNavForRole(user?.role), [user?.role]);
  const isAdminRole = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";

  // Auto-expand active route's accordion group
  useEffect(() => {
    const activeGroup = navGroups.find((g) =>
      g.items.some((i) => location.pathname === i.href || location.pathname.startsWith(`${i.href}/`))
    );
    if (activeGroup) {
      setOpenGroups((prev) => {
        if (prev[activeGroup.title]) return prev;
        const next = { ...prev, [activeGroup.title]: true };
        try { localStorage.setItem("rgmcse_nav_accordion_v1", JSON.stringify(next)); } catch {}
        return next;
      });
    }
  }, [location.pathname, navGroups]);

  const toggleGroup = (title: string) => {
    setOpenGroups((prev) => {
      const next = { ...prev, [title]: !prev[title] };
      try { localStorage.setItem("rgmcse_nav_accordion_v1", JSON.stringify(next)); } catch {}
      return next;
    });
  };
  const breadcrumbs = useMemo(
    () => buildBreadcrumbs(location.pathname, user?.role),
    [location.pathname, user?.role]
  );

  // Close mobile drawer on navigation
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const { data: notifData } = useQuery({
    queryKey: ["notifications-unread-count"],
    queryFn: async () => {
      try {
        const res = await api.get("/notifications?limit=5");
        const list = res.data?.data?.notifications || res.data?.data || [];
        const unread = Array.isArray(list) ? list.filter((n: any) => !n.isRead).length : 0;
        return { list: Array.isArray(list) ? list.slice(0, 5) : [], unread };
      } catch {
        return { list: [], unread: 0 };
      }
    },
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
    enabled: Boolean(user),
  });

  async function handleLogout(emergency = false) {
    try {
      await api.post("/auth/logout", { emergency });
    } catch {
      // Proceed with client logout even if network call fails
    } finally {
      await queryClient.cancelQueries();
      queryClient.clear();
      clearAuth();
      navigate("/login", { replace: true });
    }
  }

  function renderSidebarContent(isMobile = false) {
    const showLabels = isMobile || !collapsed;
    return (
      <div className="flex h-full flex-col bg-[#2D493B] text-white">
        <div className="flex h-13 shrink-0 items-center justify-between border-b border-white/10 px-3 py-2.5">
          {showLabels && (
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src="/assets/branding/rgmcet-logo.jpg"
                alt="RGMCET Logo"
                width={32}
                height={32}
                decoding="async"
                className="h-8 w-8 shrink-0 rounded-md object-contain bg-white p-0.5 border border-white/20"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-tight truncate text-white">RGMCSE Compiler</p>
                <p className="text-[11px] text-white/70 truncate">Academic Platform</p>
              </div>
            </div>
          )}
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="rounded-md p-1.5 text-white/75 hover:bg-[#064E3B] hover:text-white"
              aria-label="Close navigation"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              className="rounded-md p-1.5 text-white/75 hover:bg-[#064E3B] hover:text-white"
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            >
              {collapsed ? (
                <PanelLeftOpen className="h-4 w-4" />
              ) : (
                <PanelLeftClose className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-3 space-y-1.5" aria-label="Primary Navigation">
          {navGroups.map((group) => {
            const isSingleDirect = isAdminRole && group.items.length === 1;
            const isExpanded = !isAdminRole || !showLabels || Boolean(openGroups[group.title]);
            return (
              <div key={group.title} className="space-y-0.5">
                {isSingleDirect ? (
                  <NavLink
                    to={group.items[0].href}
                    title={!showLabels ? group.items[0].label : undefined}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm font-semibold transition-all duration-150",
                        isActive
                          ? "bg-[#FF7F50] text-white shadow-sm"
                          : "text-white/90 hover:bg-white/10 hover:text-white",
                        !showLabels && "justify-center px-2"
                      )
                    }
                  >
                    {(() => {
                      const Icon = group.items[0].icon;
                      return <Icon className="h-4 w-4 shrink-0" />;
                    })()}
                    {showLabels && <span className="truncate">{group.title}</span>}
                  </NavLink>
                ) : (
                  <>
                    {showLabels && (
                      isAdminRole ? (
                        <button
                          type="button"
                          onClick={() => toggleGroup(group.title)}
                          className="flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-xs font-bold uppercase tracking-wider text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                          aria-expanded={isExpanded}
                        >
                          <span className="truncate">{group.title}</span>
                          <ChevronDown
                            className={cn(
                              "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
                              isExpanded ? "rotate-180" : "rotate-0"
                            )}
                          />
                        </button>
                      ) : (
                        <p className="px-2.5 pt-2 text-[11px] font-semibold uppercase tracking-wider text-white/55">
                          {group.title}
                        </p>
                      )
                    )}
                    <div
                      className={cn(
                        "space-y-0.5 overflow-hidden transition-all duration-200",
                        isExpanded ? "max-h-[600px] opacity-100" : "max-h-0 opacity-0",
                        isAdminRole && showLabels && "ml-2 border-l border-white/15 pl-1.5"
                      )}
                    >
                      {group.items.map((item) => (
                        <div key={item.href}>
                          <NavLink
                            to={item.href}
                            end={item.href === "/discussions"}
                            title={!showLabels ? item.label : undefined}
                            className={({ isActive }) =>
                              cn(
                                "flex items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-sm font-medium transition-all duration-150",
                                isActive
                                  ? "bg-[#FF7F50] text-white font-semibold shadow-sm"
                                  : "text-white/85 hover:bg-white/10 hover:text-white",
                                !showLabels && "justify-center px-2"
                              )
                            }
                          >
                            <item.icon className="h-4 w-4 shrink-0" />
                            {showLabels && <span className="truncate">{item.label}</span>}
                          </NavLink>

                          {showLabels && item.children && item.children.length > 0 && (
                            <div className="ml-4 mt-0.5 space-y-0.5 border-l border-white/15 pl-2">
                              {item.children.map((child) => (
                                <NavLink
                                  key={child.href}
                                  to={child.href}
                                  className={({ isActive }) =>
                                    cn(
                                      "flex items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-medium transition-colors",
                                      isActive
                                        ? "bg-[#F58220] text-white font-semibold"
                                        : "text-white/75 hover:bg-[#064E3B] hover:text-white"
                                    )
                                  }
                                >
                                  <child.icon className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">{child.label}</span>
                                </NavLink>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </nav>

        <div className="border-t border-white/10 p-3 space-y-2">
          {showLabels ? (
            <div className="space-y-0.5">
              <p className="text-xs font-semibold truncate text-white">{user?.fullName || "User"}</p>
              <p className="text-[11px] text-white/70 truncate">
                {student?.registrationNumber || user?.registrationNumber || user?.email}
              </p>
              <p className="text-[11px] text-white/60 capitalize">
                {String(user?.role || "").toLowerCase().replace("_", " ")}
                {student?.group ? ` • Group ${student.group}` : ""}
              </p>
            </div>
          ) : (
            <div className="flex justify-center">
              <User className="h-4 w-4 text-white/70" />
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleLogout(false)}
            className={cn(
              "flex w-full items-center gap-2 rounded-[10px] px-2.5 py-2 text-xs font-semibold text-white/90 hover:bg-[#FF7F50] hover:text-white transition-colors",
              !showLabels && "justify-center px-2"
            )}
            title="Logout"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            {showLabels && <span>Logout</span>}
          </button>
        </div>
      </div>
    );
  }

  const profilePath =
    user?.role === "ADMIN" || user?.role === "SUPER_ADMIN"
      ? "/admin/settings"
      : user?.role === "FACULTY"
      ? "/faculty/dashboard"
      : "/student/profile";

  const isCompilerRoute =
    location.pathname === "/student/compiler" ||
    /^\/problems\/[^/]+\/compiler$/.test(location.pathname) ||
    /^\/contests\/[^/]+\/compiler$/.test(location.pathname);

  const [inFullscreen, setInFullscreen] = useState<boolean>(() =>
    typeof document !== "undefined" ? Boolean(document.fullscreenElement) : false
  );

  useEffect(() => {
    const sync = () => setInFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  if (isProtectedBattleActive || (isCompilerRoute && inFullscreen)) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-background text-foreground">
        <ErrorBoundary>
          <Suspense fallback={<RouteLoadingFallback compiler={isCompilerRoute} />}>
            <Outlet />
          </Suspense>
        </ErrorBoundary>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "hidden md:block shrink-0 border-r border-[#064E3B] transition-all duration-200",
          collapsed ? "w-16" : "w-60"
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full border-r border-border bg-card shadow-xl overflow-y-auto">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 overflow-hidden">
        <header className="shrink-0">
          {/* Full-width centered Institutional Header across Student, Faculty, and HOD portals */}
          <InstitutionalHeader compact />

          {/* Dedicated Toolbar Row: Mobile Trigger + Breadcrumbs + Controls */}
          <div className="h-12 border-b border-border bg-card/95 px-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="md:hidden h-11 w-11 min-h-[44px] min-w-[44px] rounded-lg hover:bg-secondary focus-visible:ring-2 focus-visible:ring-primary"
                onClick={() => setMobileOpen(true)}
                aria-label="Open navigation menu"
                title="Open navigation menu"
              >
                <Menu className="h-7 w-7" />
              </Button>
              <div className="min-w-0 truncate">
                <Breadcrumb items={breadcrumbs} />
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                onClick={toggleTheme}
                aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              >
                {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="relative h-9 w-9"
                onClick={() => navigate("/notifications")}
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {(notifData?.unread || 0) > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-accent" />
                )}
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-9 gap-2 px-2.5 text-[15px]">
                    <User className="h-4 w-4" />
                    <span className="hidden sm:inline max-w-[160px] truncate font-medium">
                      {user?.fullName || "Account"}
                    </span>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem onClick={() => navigate(profilePath)}>
                    <User className="mr-2 h-3.5 w-3.5" />
                    Profile & Settings
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => handleLogout(false)}
                    className="text-destructive focus:text-destructive"
                  >
                    <LogOut className="mr-2 h-3.5 w-3.5" />
                    Sign Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 md:p-6 animate-page-in">
          <ErrorBoundary key={location.pathname}>
            <Suspense fallback={<RouteLoadingFallback compiler={isCompilerRoute} />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
          <StudentFeedbackModal />
          <ForcePasswordChangeModal />
        </main>
      </div>
    </div>
  );
}
