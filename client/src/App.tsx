import { createBrowserRouter, RouterProvider, Navigate } from "react-router-dom";
import { MainLayout } from "./layouts/MainLayout";
import { Login } from "./pages/auth/Login";
import { ForgotPassword } from "./pages/auth/ForgotPassword";
import { ResetPassword } from "./pages/auth/ResetPassword";
import { VerifyEmail } from "./pages/auth/VerifyEmail";

// Student pages
import { StudentDashboard } from "./pages/student/StudentDashboard";
import { StudentLabs } from "./pages/student/StudentLabs";
import { StudentLeaderboard } from "./pages/student/StudentLeaderboard";
import { OnlineCompiler } from "./pages/student/OnlineCompiler";
import { ProfileComplete } from "./pages/student/ProfileComplete";
import { MyProfile } from "./pages/student/MyProfile";

// Discussions
import { DiscussionFeed } from "./pages/discussions/Feed";
import { CreateDiscussion } from "./pages/discussions/Create";
import { DiscussionDetails } from "./pages/discussions/Detail";

// Faculty pages
import { FacultyDashboard } from "./pages/faculty/FacultyDashboard";
import { FacultySubmissions } from "./pages/faculty/FacultySubmissions";

// Admin / HOD pages
import { AdminDashboard } from "./pages/admin/AdminDashboard";
import { AdminStudentAllocations } from "./pages/admin/AdminStudentAllocations";
import { AdminImport } from "./pages/admin/AdminImport";
import { StudentCredentialImport } from "./pages/admin/StudentCredentialImport";

const router = createBrowserRouter([
  // Public - root URL goes directly to login for unauthenticated users
  { path: "/", element: <Login /> },
  { path: "/login", element: <Login /> },
  { path: "/forgot-password", element: <ForgotPassword /> },
  { path: "/reset-password", element: <ResetPassword /> },
  { path: "/verify-email", element: <VerifyEmail /> },

  // Authenticated - common layout (no path conflict with public routes above)
  {
    path: "/",
    element: <MainLayout />,
    children: [
      { path: "dashboard", element: <Navigate to="/student/dashboard" replace /> },
      { path: "profile", element: <Navigate to="/student/dashboard" replace /> },
      { path: "logout", element: <Navigate to="/login" replace /> },

      // Student routes
      { path: "student/dashboard", element: <StudentDashboard /> },
      { path: "student/labs", element: <StudentLabs /> },
      { path: "student/leaderboard", element: <StudentLeaderboard /> },
      { path: "student/compiler", element: <OnlineCompiler /> },
      { path: "student/profile/complete", element: <ProfileComplete /> },
      { path: "student/profile", element: <MyProfile /> },

      // Discussions (all authenticated roles)
      { path: "discussions", element: <DiscussionFeed /> },
      { path: "discussions/create", element: <CreateDiscussion /> },
      { path: "discussions/:topicId", element: <DiscussionDetails /> },

      // Faculty routes
      { path: "faculty/dashboard", element: <FacultyDashboard /> },
      { path: "faculty/submissions", element: <FacultySubmissions /> },

      // Admin / HOD routes
      { path: "admin/dashboard", element: <AdminDashboard /> },
      { path: "admin/student-allocations", element: <AdminStudentAllocations /> },
      { path: "admin/import", element: <AdminImport /> },
      { path: "admin/credential-import", element: <StudentCredentialImport /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
