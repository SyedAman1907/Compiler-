"use client";

import { Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "./Sidebar";
import { User, Bell, LogOut, ChevronRight } from "lucide-react";
import { useAuthStore } from "@/stores/authStore";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";

export function MainLayout() {
  const location = useLocation();
  const { user, clearAuth } = useAuthStore();

  const isActive = (href: string) => location.pathname === href || (href !== "/" && location.pathname.startsWith(href));

  return (
    <div className="flex h-screen bg-background">
      <Sidebar />

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="h-12 border-b border-border bg-card flex items-center justify-between px-4">
          <div className="flex items-center gap-4">
            <button className="md:hidden p-1.5 text-muted-foreground hover:bg-secondary rounded">
              <ChevronRight className="h-4 w-4" />
            </button>
            <h1 className="text-sm font-semibold text-dark-espresso tracking-tight">
              {location.pathname.split("/").pop()?.replace(/-/g, " ") || "Dashboard"}
            </h1>
          </div>

          <div className="flex items-center gap-4">
            <button className="p-1.5 text-muted-foreground hover:bg-secondary rounded" aria-label="Notifications">
              <Bell className="h-4 w-4" />
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button className="flex items-center gap-2 rounded bg-secondary px-2 py-1 text-xs font-medium hover:bg-secondary/80" aria-label="User profile">
                  <User className="h-3 w-3" />
                  <span className="hidden md:inline">{user?.fullName || "User"}</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => navigateToProfile()}>
                  Profile
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => { clearAuth(); window.location.href = "/login"; }} className="text-destructive">
                  <LogOut className="mr-2 h-3 w-3" /> Logout
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4">
          <Outlet />
        </main>
      </div>
    </div>
  );

  function navigateToProfile() {
    const role = user?.role || "STUDENT";
    if (role === "ADMIN" || role === "SUPER_ADMIN") {
      window.location.href = "/admin/dashboard";
    } else if (role === "FACULTY") {
      window.location.href = "/faculty/dashboard";
    } else {
      window.location.href = "/student/dashboard";
    }
  }
}
