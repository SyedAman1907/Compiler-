import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom";
import { AppShell } from "@/layouts/AppShell";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Login } from "@/pages/auth/Login";
import { ForgotPassword } from "@/pages/auth/ForgotPassword";
import { ResetPassword } from "@/pages/auth/ResetPassword";
import { VerifyEmail } from "@/pages/auth/VerifyEmail";
import { ProfileComplete } from "@/pages/student/ProfileComplete";
import { PageSkeleton } from "@/components/skeletons/Skeletons";

// Lazy-loaded Student pages
const StudentDashboardPage = lazy(() =>
  import("@/features/student/StudentDashboardPage").then((m) => ({ default: m.StudentDashboardPage }))
);
const StudentLabsPage = lazy(() =>
  import("@/features/student/StudentLabsPage").then((m) => ({ default: m.StudentLabsPage }))
);
const PracticeProblemsPage = lazy(() =>
  import("@/features/student/PracticeProblemsPage").then((m) => ({ default: m.PracticeProblemsPage }))
);
const CompilerWorkspacePage = lazy(() =>
  import("@/features/student/CompilerWorkspacePage").then((m) => ({ default: m.CompilerWorkspacePage }))
);
const StudentContestsPage = lazy(() =>
  import("@/features/student/StudentContestsPage").then((m) => ({ default: m.StudentContestsPage }))
);
const StudentAttendancePage = lazy(() =>
  import("@/features/student/StudentAcademicsPages").then((m) => ({ default: m.StudentAttendancePage }))
);
const StudentPerformancePage = lazy(() =>
  import("@/features/student/StudentAcademicsPages").then((m) => ({ default: m.StudentPerformancePage }))
);
const MyProfile = lazy(() =>
  import("@/pages/student/MyProfile").then((m) => ({ default: m.MyProfile }))
);

const HodCompilerMonitoringPage = lazy(() =>
  import("@/features/admin/HodCompilerMonitoring").then((m) => ({
    default: m.HodCompilerMonitoringPage,
  }))
);

// Lazy-loaded Discussions & Shared pages
const DiscussionFeed = lazy(() =>
  import("@/pages/discussions/Feed").then((m) => ({ default: m.DiscussionFeed }))
);
const CreateDiscussion = lazy(() =>
  import("@/pages/discussions/Create").then((m) => ({ default: m.CreateDiscussion }))
);
const DiscussionDetails = lazy(() =>
  import("@/pages/discussions/Detail").then((m) => ({ default: m.DiscussionDetails }))
);
const MyDiscussionsPage = lazy(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.MyDiscussionsPage }))
);
const MyBookmarksPage = lazy(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.MyBookmarksPage }))
);
const AcademicLeaderboardPage = lazy(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.AcademicLeaderboardPage }))
);
const CommunityLeaderboardPage = lazy(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.CommunityLeaderboardPage }))
);
const NotificationsPage = lazy(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.NotificationsPage }))
);

// Lazy-loaded Faculty pages
const FacultyDashboardPage = lazy(() =>
  import("@/features/faculty/FacultyPortalPages").then((m) => ({ default: m.FacultyDashboardPage }))
);
const FacultyStudentsPage = lazy(() =>
  import("@/features/faculty/FacultyPortalPages").then((m) => ({ default: m.FacultyStudentsPage }))
);
const FacultyReportsPage = lazy(() =>
  import("@/features/faculty/FacultyPortalPages").then((m) => ({ default: m.FacultyReportsPage }))
);
const FacultySubmissions = lazy(() =>
  import("@/pages/faculty/FacultySubmissions").then((m) => ({ default: m.FacultySubmissions }))
);
const FacultyLabSessions = lazy(() =>
  import("@/pages/faculty/FacultyLabSessions").then((m) => ({ default: m.FacultyLabSessions }))
);
const FacultyQuestionBank = lazy(() =>
  import("@/pages/faculty/FacultyQuestionBank").then((m) => ({ default: m.FacultyQuestionBank }))
);
const FacultyAttendance = lazy(() =>
  import("@/pages/faculty/FacultyAttendance").then((m) => ({ default: m.FacultyAttendance }))
);
const FacultyMarks = lazy(() =>
  import("@/pages/faculty/FacultyMarks").then((m) => ({ default: m.FacultyMarks }))
);
const FacultyViolations = lazy(() =>
  import("@/pages/faculty/FacultyViolations").then((m) => ({ default: m.FacultyViolations }))
);
const FacultyFeedback = lazy(() =>
  import("@/pages/faculty/FacultyFeedback").then((m) => ({ default: m.FacultyFeedback }))
);
const FacultyLabRecordsPage = lazy(() =>
  import("@/features/shared/LabRecordsManagementPages").then((m) => ({ default: m.FacultyLabRecordsPage }))
);
const HodLabRecordsPage = lazy(() =>
  import("@/features/shared/LabRecordsManagementPages").then((m) => ({ default: m.HodLabRecordsPage }))
);

// Lazy-loaded Admin / HOD pages
const HodDashboardPage = lazy(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodDashboardPage }))
);
const HodStudentsPage = lazy(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodStudentsPage }))
);
const HodAllocationsPage = lazy(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodAllocationsPage }))
);
const HodFacultyPage = lazy(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodFacultyPage }))
);
const HodReportsPage = lazy(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodReportsPage }))
);
const HodAuditLogsPage = lazy(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodAuditLogsPage }))
);
const StudentCredentialImport = lazy(() =>
  import("@/pages/admin/StudentCredentialImport").then((m) => ({ default: m.StudentCredentialImport }))
);
const AdminLiveLabs = lazy(() =>
  import("@/pages/admin/AdminLiveLabs").then((m) => ({ default: m.AdminLiveLabs }))
);
const AdminQuestionBank = lazy(() =>
  import("@/pages/admin/AdminQuestionBank").then((m) => ({ default: m.AdminQuestionBank }))
);
const AdminContests = lazy(() =>
  import("@/pages/admin/AdminContests").then((m) => ({ default: m.AdminContests }))
);
const AdminAttendance = lazy(() =>
  import("@/pages/admin/AdminAttendance").then((m) => ({ default: m.AdminAttendance }))
);
const AdminViolations = lazy(() =>
  import("@/pages/admin/AdminViolations").then((m) => ({ default: m.AdminViolations }))
);
const AdminFeedback = lazy(() =>
  import("@/pages/admin/AdminFeedback").then((m) => ({ default: m.AdminFeedback }))
);
const AdminSettings = lazy(() =>
  import("@/pages/admin/AdminSettings").then((m) => ({ default: m.AdminSettings }))
);
const AdminImport = lazy(() =>
  import("@/pages/admin/AdminImport").then((m) => ({ default: m.AdminImport }))
);

const router = createBrowserRouter([
  // Public routes
  { path: "/", element: <Login /> },
  { path: "/login", element: <Login /> },
  { path: "/forgot-password", element: <ForgotPassword /> },
  { path: "/reset-password", element: <ResetPassword /> },
  { path: "/verify-email", element: <VerifyEmail /> },

  // Student first-time profile completion gate
  {
    element: <ProtectedRoute allowedRoles={["STUDENT"]} requireProfileComplete={false} />,
    children: [
      { path: "/student/profile/complete", element: <ProfileComplete /> },
    ],
  },

  // Authenticated portal routes wrapped in AppShell
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppShell />,
        children: [
          // Student routes
          {
            element: <ProtectedRoute allowedRoles={["STUDENT"]} />,
            children: [
              { path: "/student/dashboard", element: <StudentDashboardPage /> },
              { path: "/student/labs", element: <StudentLabsPage /> },
              { path: "/student/practice", element: <PracticeProblemsPage /> },
              { path: "/student/compiler", element: <CompilerWorkspacePage /> },
              { path: "/student/contests", element: <StudentContestsPage /> },
              { path: "/student/leaderboard", element: <AcademicLeaderboardPage /> },
              { path: "/student/attendance", element: <StudentAttendancePage /> },
              { path: "/student/performance", element: <StudentPerformancePage /> },
              { path: "/student/profile", element: <MyProfile /> },
            ],
          },

          // Faculty routes
          {
            element: <ProtectedRoute allowedRoles={["FACULTY"]} />,
            children: [
              { path: "/faculty/dashboard", element: <FacultyDashboardPage /> },
              { path: "/faculty/students", element: <FacultyStudentsPage /> },
              { path: "/faculty/labs", element: <FacultyLabSessions /> },
              { path: "/faculty/questions", element: <FacultyQuestionBank /> },
              { path: "/faculty/submissions", element: <FacultySubmissions /> },
              { path: "/faculty/lab-records", element: <FacultyLabRecordsPage /> },
              { path: "/faculty/attendance", element: <FacultyAttendance /> },
              { path: "/faculty/marks", element: <FacultyMarks /> },
              { path: "/faculty/violations", element: <FacultyViolations /> },
              { path: "/faculty/feedback", element: <FacultyFeedback /> },
              { path: "/faculty/leaderboard", element: <AcademicLeaderboardPage /> },
              { path: "/faculty/reports", element: <FacultyReportsPage /> },
            ],
          },

          // Admin / HOD routes
          {
            element: <ProtectedRoute allowedRoles={["ADMIN", "SUPER_ADMIN"]} />,
            children: [
              { path: "/admin/dashboard", element: <HodDashboardPage /> },
              { path: "/admin/students", element: <HodStudentsPage /> },
              { path: "/admin/credential-import", element: <StudentCredentialImport /> },
              { path: "/admin/faculty", element: <HodFacultyPage /> },
              { path: "/admin/academic", element: <AdminImport /> },
              { path: "/admin/student-allocations", element: <HodAllocationsPage /> },
              { path: "/admin/live-labs", element: <AdminLiveLabs /> },
              { path: "/admin/compiler-monitoring", element: <HodCompilerMonitoringPage /> },
              { path: "/admin/lab-records", element: <HodLabRecordsPage /> },
              { path: "/admin/questions", element: <AdminQuestionBank /> },
              { path: "/admin/contests", element: <AdminContests /> },
              { path: "/admin/attendance", element: <AdminAttendance /> },
              { path: "/admin/violations", element: <AdminViolations /> },
              { path: "/admin/feedback", element: <AdminFeedback /> },
              { path: "/admin/moderation", element: <DiscussionFeed /> },
              { path: "/admin/reports", element: <HodReportsPage /> },
              { path: "/admin/audit-logs", element: <HodAuditLogsPage /> },
              { path: "/admin/settings", element: <AdminSettings /> },
            ],
          },

          // Shared authenticated routes (Discussions & Notifications)
          { path: "/discussions", element: <DiscussionFeed /> },
          { path: "/discussions/create", element: <CreateDiscussion /> },
          { path: "/discussions/mine", element: <MyDiscussionsPage /> },
          { path: "/discussions/bookmarks", element: <MyBookmarksPage /> },
          { path: "/discussions/leaderboard", element: <CommunityLeaderboardPage /> },
          { path: "/discussions/:topicId", element: <DiscussionDetails /> },
          { path: "/notifications", element: <NotificationsPage /> },
        ],
      },
    ],
  },

  // Fallback
  { path: "*", element: <Navigate to="/login" replace /> },
]);

export default function App() {
  return (
    <Suspense fallback={<div className="p-6"><PageSkeleton /></div>}>
      <RouterProvider router={router} />
    </Suspense>
  );
}
