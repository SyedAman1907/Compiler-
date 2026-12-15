import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuthStore } from "@/stores/authStore";

interface ProtectedRouteProps {
  allowedRoles?: string[];
  requireProfileComplete?: boolean;
}

export function ProtectedRoute({
  allowedRoles,
  requireProfileComplete = true,
}: ProtectedRouteProps) {
  const { user, token, student } = useAuthStore();
  const location = useLocation();

  if (!user || !token) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  const role = String(user.role).toUpperCase();

  if (allowedRoles && allowedRoles.length > 0) {
    const normalizedAllowed = allowedRoles.map((r) => r.toUpperCase());
    if (!normalizedAllowed.includes(role)) {
      if (role === "ADMIN" || role === "SUPER_ADMIN") {
        return <Navigate to="/admin/dashboard" replace />;
      }
      if (role === "FACULTY") {
        return <Navigate to="/faculty/dashboard" replace />;
      }
      return <Navigate to="/student/dashboard" replace />;
    }
  }

  // Enforce student profile completion gate before accessing student portal
  if (
    requireProfileComplete &&
    role === "STUDENT" &&
    student &&
    student.profileCompleted === false &&
    location.pathname !== "/student/profile/complete"
  ) {
    return <Navigate to="/student/profile/complete" replace />;
  }

  return <Outlet />;
}
