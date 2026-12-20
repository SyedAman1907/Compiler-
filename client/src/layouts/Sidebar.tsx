"use client";

import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Code2,
  FileCode,
  Trophy,
  Users,
  User,
  Plus,
  LogOut,
  ShieldCheck,
  BarChart3,
  Settings,
  ClipboardList,
  Mail,
  Award,
  Code,
  ShieldAlert,
  GraduationCap,
  Rocket,
  Briefcase,
  Activity,
  Monitor,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileText,
  Upload,
  MessageCircle,
  Zap,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useThemeStore } from "@/stores/themeStore";
import { useAuthStore } from "@/stores/authStore";
import { Separator } from "@/components/ui/separator";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

interface SidebarItem {
  label: string;
  href: string;
  icon: React.ElementType;
  roles: string[];
}

const STUDENT_ITEMS: SidebarItem[] = [
  { label: "Dashboard", href: "/student/dashboard", icon: LayoutDashboard, roles: ["STUDENT"] },
  { label: "My Labs", href: "/student/labs", icon: FileCode, roles: ["STUDENT"] },
  { label: "Smart Viva", href: "/student/viva", icon: GraduationCap, roles: ["STUDENT"] },
  { label: "Battles", href: "/student/battles", icon: Zap, roles: ["STUDENT"] },
  { label: "Battle History", href: "/student/battle-history", icon: Clock, roles: ["STUDENT"] },
  { label: "Rating Leaderboard", href: "/student/rating-leaderboard", icon: Trophy, roles: ["STUDENT"] },
  { label: "Discussions", href: "/discussions", icon: MessageCircle, roles: ["STUDENT"] },
  { label: "Leaderboard", href: "/student/leaderboard", icon: BarChart3, roles: ["STUDENT"] },
  { label: "Compiler", href: "/student/compiler", icon: Code, roles: ["STUDENT"] },
  { label: "Profile", href: "/student/profile", icon: User, roles: ["STUDENT"] },
];

const FACULTY_ITEMS: SidebarItem[] = [
  { label: "Dashboard", href: "/faculty/dashboard", icon: LayoutDashboard, roles: ["FACULTY"] },
  { label: "Smart Viva", href: "/faculty/viva", icon: GraduationCap, roles: ["FACULTY"] },
  { label: "Discussions", href: "/discussions", icon: MessageCircle, roles: ["FACULTY"] },
  { label: "Submissions", href: "/faculty/submissions", icon: ClipboardList, roles: ["FACULTY"] },
];

const ADMIN_ITEMS: SidebarItem[] = [
  { label: "Dashboard", href: "/admin/dashboard", icon: LayoutDashboard, roles: ["ADMIN", "SUPER_ADMIN"] },
  { label: "Student Allocations", href: "/admin/student-allocations", icon: Users, roles: ["ADMIN", "SUPER_ADMIN"] },
  { label: "Import Records", href: "/admin/import", icon: FileText, roles: ["ADMIN", "SUPER_ADMIN"] },
  { label: "Credential Import", href: "/admin/credential-import", icon: Upload, roles: ["ADMIN", "SUPER_ADMIN"] },
];

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, clearAuth } = useAuthStore();
  const { theme, toggleTheme } = useThemeStore();

  const userRole = user?.role || "STUDENT";

  const isActive = (href: string) => location.pathname === href || (href !== "/" && location.pathname.startsWith(href));

  const items = getItemsForRole(userRole);

  return (
    <aside
      className={cn(
        "fixed left-0 top-0 z-20 h-full border-r border-border bg-card transition-all duration-300",
        collapsed ? "w-16" : "w-60"
      )}
    >
      <div className="flex h-full flex-col">
        <div className="flex h-12 items-center justify-between gap-4 border-b border-border bg-background px-3">
          {!collapsed && (
            <div className="flex items-center gap-2">
              <div className="h-6 w-6 rounded bg-dark-espresso flex items-center justify-center text-white text-xs font-bold">C</div>
              <span className="font-bold text-sm tracking-tight text-dark-espresso">CYNEX</span>
            </div>
          )}
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary"
            aria-label="Toggle sidebar"
          >
            {collapsed ? (
              <span className="sr-only">Open sidebar</span>
            ) : (
              <span className="sr-only">Close sidebar</span>
            )}
            {collapsed ? (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 12h14m-7-7v14"/></svg>
            ) : (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 12H4"/></svg>
            )}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto space-y-1 p-2">
          {items.map((item) => {
            const active = isActive(item.href);
            const roleMatch = item.roles.includes(userRole);
            return (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  // Request browser fullscreen on Compiler entry (user activation)
                  if (item.label === "Compiler" && roleMatch) {
                    const el = document.documentElement;
                    const req = el.requestFullscreen || (el as any).webkitRequestFullscreen || (el as any).msRequestFullscreen;
                    if (req) {
                      void req.call(el).catch(() => {});
                    }
                  }
                  if (roleMatch) navigate(item.href);
                }}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                  active && roleMatch
                    ? "bg-accent text-dark-espresso"
                    : !roleMatch
                    ? "text-muted-foreground opacity-60 pointer-events-none"
                    : "text-dark-espresso hover:bg-secondary hover:text-dark-espresso"
                )}
              >
                <item.icon className={cn("h-4 w-4", active && roleMatch ? "text-dark-espresso" : "text-muted-foreground")} />
                {!collapsed && item.label}
              </a>
            );
          })}
        </nav>

        <div className="border-t border-border pt-2 pb-1">
          <div className="px-2 space-y-1">
            {!collapsed && (
              <div className="px-1 space-y-0.5">
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{user?.fullName || "User"}</p>
                <p className="text-xs text-muted-foreground truncate">{user?.email || ""}</p>
                <p className="text-xs text-muted-foreground capitalize">{userRole.toLowerCase()}</p>
              </div>
            )}
            <Separator />
            <div className="px-2">
              <button
                onClick={toggleTheme}
                className="w-full flex items-center gap-2 rounded-md px-2 py-2 text-sm text-muted-foreground hover:bg-secondary"
              >
                {theme === "dark" ? (
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>
                ) : (
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0"/></svg>
                )}
                {theme}
              </button>
            </div>
            <Separator />
            <div className="px-2">
              <button
                onClick={() => { clearAuth(); navigate("/login"); }}
                className="w-full flex items-center gap-2 rounded-md px-2 py-2 text-sm text-destructive hover:bg-destructive/10"
              >
                <LogOut className="h-3 w-3" />
                {!collapsed && "Sign out"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}

function getItemsForRole(role: string): SidebarItem[] {
  if (role === "ADMIN" || role === "SUPER_ADMIN") return ADMIN_ITEMS;
  if (role === "FACULTY") return FACULTY_ITEMS;
  return STUDENT_ITEMS;
}
