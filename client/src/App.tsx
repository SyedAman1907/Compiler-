import { ComponentType, lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom";
import { AppShell } from "@/layouts/AppShell";
import { ProtectedRoute } from "@/components/auth/ProtectedRoute";
import { Login } from "@/pages/auth/Login";
import { ForgotPassword } from "@/pages/auth/ForgotPassword";
import { ResetPassword } from "@/pages/auth/ResetPassword";
import { VerifyEmail } from "@/pages/auth/VerifyEmail";
import { VerifyCertificatePage } from "@/pages/public/VerifyCertificatePage";
import { StudentFeedbackPage } from "@/pages/student/StudentFeedbackPage";
import { ProfileComplete } from "@/pages/student/ProfileComplete";
import { PageSkeleton } from "@/components/skeletons/Skeletons";

const CHUNK_RELOAD_KEY = "rgmcse_chunk_reload_v1";
const CHUNK_ERROR_RE =
  /Failed to fetch dynamically imported module|ChunkLoadError|Importing a module script failed|Loading chunk|MIME type|text\/html|timed out/i;

function withImportTimeout<T>(promise: Promise<T>, ms = 20000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`Page module loading timed out after ${Math.round(ms / 1000)}s`));
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    try {
      const mod = await withImportTimeout(factory());
      try {
        sessionStorage.removeItem(CHUNK_RELOAD_KEY);
      } catch {}
      return mod;
    } catch (firstErr: any) {
      // Brief in-memory retry for transient network hiccups before triggering a full reload
      try {
        await new Promise((r) => setTimeout(r, 600));
        const mod = await withImportTimeout(factory());
        try {
          sessionStorage.removeItem(CHUNK_RELOAD_KEY);
        } catch {}
        return mod;
      } catch (err: any) {
        const msg = String(err?.message || firstErr?.message || err || "");
        if (CHUNK_ERROR_RE.test(msg)) {
          try {
            const alreadyReloaded = sessionStorage.getItem(CHUNK_RELOAD_KEY) === "1";
            if (!alreadyReloaded) {
              sessionStorage.setItem(CHUNK_RELOAD_KEY, "1");
              window.location.reload();
              return await new Promise<{ default: T }>(() => {});
            }
          } catch {}
        }
        throw err;
      }
    }
  });
}

const ContributeQuestionPage = lazyWithRetry(() =>
  import("@/pages/student/ContributeQuestionPage").then((m) => ({ default: m.ContributeQuestionPage }))
);
const MyContributionsPage = lazyWithRetry(() =>
  import("@/pages/student/MyContributionsPage").then((m) => ({ default: m.MyContributionsPage }))
);
const HodQuestionBankPage = lazyWithRetry(() =>
  import("@/pages/admin/HodQuestionBankPage").then((m) => ({ default: m.HodQuestionBankPage }))
);
const UnifiedLeaderboardPage = lazyWithRetry(() =>
  import("@/pages/student/UnifiedLeaderboardPage").then((m) => ({ default: m.UnifiedLeaderboardPage }))
);

// Lazy-loaded Student pages
const StudentDashboardPage = lazyWithRetry(() =>
  import("@/features/student/StudentDashboardPage").then((m) => ({ default: m.StudentDashboardPage }))
);
const StudentLabsPage = lazyWithRetry(() =>
  import("@/features/student/StudentLabsPage").then((m) => ({ default: m.StudentLabsPage }))
);
const PracticeProblemsPage = lazyWithRetry(() =>
  import("@/features/student/PracticeProblemsPage").then((m) => ({ default: m.PracticeProblemsPage }))
);
const CompilerWorkspacePage = lazyWithRetry(() =>
  import("@/features/student/CompilerWorkspacePage").then((m) => ({ default: m.CompilerWorkspacePage }))
);
const StudentContestsPage = lazyWithRetry(() =>
  import("@/features/student/StudentContestsPage").then((m) => ({ default: m.StudentContestsPage }))
);
const StudentAttendancePage = lazyWithRetry(() =>
  import("@/features/student/StudentAcademicsPages").then((m) => ({ default: m.StudentAttendancePage }))
);
const StudentPerformancePage = lazyWithRetry(() =>
  import("@/features/student/StudentAcademicsPages").then((m) => ({ default: m.StudentPerformancePage }))
);
const MyProfile = lazyWithRetry(() =>
  import("@/pages/student/MyProfile").then((m) => ({ default: m.MyProfile }))
);
const StudentVivaSession = lazyWithRetry(() =>
  import("@/pages/student/VivaSession").then((m) => ({ default: m.VivaSessionPage }))
);
// Battles
const BattleArenaPage = lazyWithRetry(() =>
  import("@/pages/battles/BattleArena").then((m) => ({ default: m.BattleArena }))
);
const BattleMatchmakingPage = lazyWithRetry(() =>
  import("@/pages/battles/BattleMatchmaking").then((m) => ({ default: m.BattleMatchmaking }))
);
const BattleWorkspacePage = lazyWithRetry(() =>
  import("@/pages/battles/BattleWorkspace").then((m) => ({ default: m.BattleWorkspace }))
);
const BattleDetailsPage = lazyWithRetry(() =>
  import("@/pages/battles/BattleDetailsPage").then((m) => ({ default: m.BattleDetailsPage }))
);
const BattleHistoryPage = lazyWithRetry(() =>
  import("@/pages/battles/BattleHistory").then((m) => ({ default: m.BattleHistory }))
);
const RatingLeaderboardPage = lazyWithRetry(() =>
  import("@/pages/battles/RatingLeaderboard").then((m) => ({ default: m.RatingLeaderboard }))
);
const BattleLeaderboardPage = lazyWithRetry(() =>
  import("@/pages/battles/BattleLeaderboard").then((m) => ({ default: m.BattleLeaderboardPage }))
);
// New battle pages
const BattleCreatePage = lazyWithRetry(() =>
  import("@/pages/battles/BattleCreate").then((m) => ({ default: m.BattleCreate }))
);
const BattleJoinPage = lazyWithRetry(() =>
  import("@/pages/battles/BattleJoin").then((m) => ({ default: m.BattleJoin }))
);
const BattleActivePage = lazyWithRetry(() =>
  import("@/pages/battles/BattleActive").then((m) => ({ default: m.BattleActive }))
);
const LeetCodeLeaderboardPage = lazyWithRetry(() =>
  import("@/pages/student/LeetCodeLeaderboard").then((m) => ({ default: m.LeetCodeLeaderboard }))
);
const FacultyVivaConfig = lazyWithRetry(() =>
  import("@/pages/faculty/VivaConfig").then((m) => ({ default: m.VivaConfigPage }))
);

const HodCompilerMonitoringPage = lazyWithRetry(() =>
  import("@/features/admin/HodCompilerMonitoring").then((m) => ({
    default: m.HodCompilerMonitoringPage,
  }))
);

// Lazy-loaded Discussions & Shared pages
const DiscussionFeed = lazyWithRetry(() =>
  import("@/pages/discussions/Feed").then((m) => ({ default: m.DiscussionFeed }))
);
const CreateDiscussion = lazyWithRetry(() =>
  import("@/pages/discussions/Create").then((m) => ({ default: m.CreateDiscussion }))
);
const DiscussionDetails = lazyWithRetry(() =>
  import("@/pages/discussions/Detail").then((m) => ({ default: m.DiscussionDetails }))
);
const MyDiscussionsPage = lazyWithRetry(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.MyDiscussionsPage }))
);
const MyBookmarksPage = lazyWithRetry(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.MyBookmarksPage }))
);
const AcademicLeaderboardPage = lazyWithRetry(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.AcademicLeaderboardPage }))
);
const CommunityLeaderboardPage = lazyWithRetry(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.CommunityLeaderboardPage }))
);
const NotificationsPage = lazyWithRetry(() =>
  import("@/features/shared/SharedPortalPages").then((m) => ({ default: m.NotificationsPage }))
);

// Lazy-loaded Faculty pages
const FacultyDashboardPage = lazyWithRetry(() =>
  import("@/features/faculty/FacultyPortalPages").then((m) => ({ default: m.FacultyDashboardPage }))
);
const FacultyStudentsPage = lazyWithRetry(() =>
  import("@/features/faculty/FacultyPortalPages").then((m) => ({ default: m.FacultyStudentsPage }))
);
const FacultyStudentMappingPage = lazyWithRetry(() =>
  import("@/pages/faculty/FacultyStudentMappingPage").then((m) => ({ default: m.FacultyStudentMappingPage }))
);
const FacultyReportsPage = lazyWithRetry(() =>
  import("@/features/faculty/FacultyPortalPages").then((m) => ({ default: m.FacultyReportsPage }))
);
const FacultySubmissions = lazyWithRetry(() =>
  import("@/pages/faculty/FacultySubmissions").then((m) => ({ default: m.FacultySubmissions }))
);
const FacultyLabSessions = lazyWithRetry(() =>
  import("@/pages/faculty/FacultyLabSessions").then((m) => ({ default: m.FacultyLabSessions }))
);
const FacultyQuestionBank = lazyWithRetry(() =>
  import("@/pages/faculty/FacultyQuestionBank").then((m) => ({ default: m.FacultyQuestionBank }))
);
const FacultyAttendance = lazyWithRetry(() =>
  import("@/pages/faculty/FacultyAttendance").then((m) => ({ default: m.FacultyAttendance }))
);
const FacultyMarks = lazyWithRetry(() =>
  import("@/pages/faculty/FacultyMarks").then((m) => ({ default: m.FacultyMarks }))
);
const FacultyViolations = lazyWithRetry(() =>
  import("@/pages/faculty/FacultyViolations").then((m) => ({ default: m.FacultyViolations }))
);
const FacultyFeedback = lazyWithRetry(() =>
  import("@/pages/faculty/FacultyFeedback").then((m) => ({ default: m.FacultyFeedback }))
);
const FacultyLabRecordsPage = lazyWithRetry(() =>
  import("@/features/shared/LabRecordsManagementPages").then((m) => ({ default: m.FacultyLabRecordsPage }))
);
const HodLabRecordsPage = lazyWithRetry(() =>
  import("@/features/shared/LabRecordsManagementPages").then((m) => ({ default: m.HodLabRecordsPage }))
);

// Lazy-loaded Admin / HOD pages
const HodDashboardPage = lazyWithRetry(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodDashboardPage }))
);
const HodStudentsPage = lazyWithRetry(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodStudentsPage }))
);
const HodAllocationsPage = lazyWithRetry(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodAllocationsPage }))
);
const HodFacultyPage = lazyWithRetry(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodFacultyPage }))
);
const HodReportsPage = lazyWithRetry(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodReportsPage }))
);
const HodAuditLogsPage = lazyWithRetry(() =>
  import("@/features/admin/HodPortalPages").then((m) => ({ default: m.HodAuditLogsPage }))
);
const StudentCredentialImport = lazyWithRetry(() =>
  import("@/pages/admin/StudentCredentialImport").then((m) => ({ default: m.StudentCredentialImport }))
);
const AdminLiveLabs = lazyWithRetry(() =>
  import("@/pages/admin/AdminLiveLabs").then((m) => ({ default: m.AdminLiveLabs }))
);
const HodLanguageAnalytics = lazyWithRetry(() =>
  import("@/pages/admin/HodLanguageAnalytics").then((m) => ({ default: m.HodLanguageAnalytics }))
);
const HodAcademicIntelligencePage = lazyWithRetry(() =>
  import("@/pages/admin/HodAcademicIntelligencePage").then((m) => ({ default: m.HodAcademicIntelligencePage }))
);
const MarksManagementPage = lazyWithRetry(() =>
  import("@/pages/admin/MarksManagementPage").then((m) => ({ default: m.MarksManagementPage }))
);
const PlacementLeaderboardPage = lazyWithRetry(() =>
  import("@/pages/placement/PlacementLeaderboardPage").then((m) => ({ default: m.PlacementLeaderboardPage }))
);
const InternalMarksPage = lazyWithRetry(() =>
  import("@/pages/faculty/InternalMarksPage").then((m) => ({ default: m.InternalMarksPage }))
);
const StudentInternalMarksPage = lazyWithRetry(() =>
  import("@/pages/student/StudentInternalMarksPage").then((m) => ({ default: m.StudentInternalMarksPage }))
);
const AdminQuestionBank = lazyWithRetry(() =>
  import("@/pages/admin/AdminQuestionBank").then((m) => ({ default: m.AdminQuestionBank }))
);
const AdminContests = lazyWithRetry(() =>
  import("@/pages/admin/AdminContests").then((m) => ({ default: m.AdminContests }))
);
const AdminAttendance = lazyWithRetry(() =>
  import("@/pages/admin/AdminAttendance").then((m) => ({ default: m.AdminAttendance }))
);
const AdminViolations = lazyWithRetry(() =>
  import("@/pages/admin/AdminViolations").then((m) => ({ default: m.AdminViolations }))
);
const AdminFeedback = lazyWithRetry(() =>
  import("@/pages/admin/AdminFeedback").then((m) => ({ default: m.AdminFeedback }))
);
const AdminSettings = lazyWithRetry(() =>
  import("@/pages/admin/AdminSettings").then((m) => ({ default: m.AdminSettings }))
);
const AdminSystemHealth = lazyWithRetry(() =>
  import("@/pages/admin/AdminSystemHealth").then((m) => ({ default: m.AdminSystemHealth }))
);
const AdminBattleManagementPage = lazyWithRetry(() =>
  import("@/pages/admin/AdminBattleManagement").then((m) => ({ default: m.AdminBattleManagementPage }))
);
const AdminBattleQuestionBankPage = lazyWithRetry(() =>
  import("@/pages/admin/AdminBattleQuestionBank").then((m) => ({ default: m.AdminBattleQuestionBankPage }))
);
const AdminImport = lazyWithRetry(() =>
  import("@/pages/admin/AdminImport").then((m) => ({ default: m.AdminImport }))
);

const router = createBrowserRouter([
  // Public routes
  { path: "/", element: <Login /> },
  { path: "/login", element: <Login /> },
  { path: "/forgot-password", element: <ForgotPassword /> },
  { path: "/reset-password", element: <ResetPassword /> },
  { path: "/verify-email", element: <VerifyEmail /> },
  { path: "/verify/certificate/:verificationId", element: <VerifyCertificatePage /> },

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
              { path: "/problems/:problemId/compiler", element: <CompilerWorkspacePage /> },
              { path: "/student/viva", element: <StudentVivaSession /> },
              { path: "/student/battles", element: <BattleArenaPage /> },
              { path: "/student/battles/create", element: <BattleCreatePage /> },
              { path: "/student/battles/join", element: <BattleJoinPage /> },
              { path: "/student/battles/active", element: <BattleActivePage /> },
              { path: "/student/battles/matchmaking", element: <BattleMatchmakingPage /> },
              { path: "/student/battles/:battleId", element: <BattleWorkspacePage /> },
              { path: "/student/battles/:battleId/details", element: <BattleDetailsPage /> },
              { path: "/student/battle-history", element: <BattleHistoryPage /> },
              { path: "/student/battles/leaderboard", element: <BattleLeaderboardPage /> },
              { path: "/student/rating-leaderboard", element: <RatingLeaderboardPage /> },
              { path: "/student/contests", element: <StudentContestsPage /> },
              { path: "/contests/:contestId/compiler", element: <CompilerWorkspacePage /> },
              { path: "/student/contribute-question", element: <ContributeQuestionPage /> },
              { path: "/student/contributions", element: <MyContributionsPage /> },
              { path: "/student/leaderboard", element: <UnifiedLeaderboardPage defaultTab="overall" /> },
              { path: "/student/placement-leaderboard", element: <PlacementLeaderboardPage /> },
              { path: "/student/leetcode-leaderboard", element: <UnifiedLeaderboardPage defaultTab="leetcode" /> },
              { path: "/student/attendance", element: <StudentAttendancePage /> },
              { path: "/student/performance", element: <StudentPerformancePage /> },
              { path: "/student/internal-marks", element: <StudentInternalMarksPage /> },
              { path: "/student/feedback", element: <StudentFeedbackPage /> },
              { path: "/student/profile", element: <MyProfile /> },
            ],
          },

          // Faculty routes
          {
            element: <ProtectedRoute allowedRoles={["FACULTY"]} />,
            children: [
              { path: "/faculty/dashboard", element: <FacultyDashboardPage /> },
              { path: "/faculty/viva", element: <FacultyVivaConfig /> },
              { path: "/faculty/students", element: <FacultyStudentsPage /> },
              { path: "/faculty/mapping", element: <FacultyStudentMappingPage /> },
              { path: "/faculty/labs", element: <FacultyLabSessions /> },
              { path: "/faculty/lab-sessions/create", element: <Navigate to="/faculty/live-labs?create=1" replace /> },
              { path: "/faculty/lab-sessions/:id", element: <Navigate to="/faculty/live-labs" replace /> },
              { path: "/faculty/lab-sessions/:id/edit", element: <Navigate to="/faculty/live-labs" replace /> },
              { path: "/faculty/questions", element: <FacultyQuestionBank /> },
              { path: "/faculty/contribute-question", element: <ContributeQuestionPage /> },
              { path: "/faculty/live-labs", element: <AdminLiveLabs /> },
              { path: "/faculty/internal-marks", element: <InternalMarksPage /> },
              { path: "/faculty/submissions", element: <FacultySubmissions /> },
              { path: "/faculty/lab-records", element: <FacultyLabRecordsPage /> },
              { path: "/faculty/attendance", element: <FacultyAttendance /> },
              { path: "/faculty/marks", element: <FacultyMarks /> },
              { path: "/faculty/violations", element: <FacultyViolations /> },
              { path: "/faculty/feedback", element: <FacultyFeedback /> },
              { path: "/faculty/leaderboard", element: <UnifiedLeaderboardPage defaultTab="overall" /> },
              { path: "/faculty/placement-leaderboard", element: <PlacementLeaderboardPage /> },
              { path: "/faculty/reports", element: <FacultyReportsPage /> },
            ],
          },

          // Admin / HOD routes
          {
            element: <ProtectedRoute allowedRoles={["ADMIN", "SUPER_ADMIN"]} />,
            children: [
              { path: "/admin/dashboard", element: <HodDashboardPage /> },
              { path: "/admin/academic-intelligence", element: <HodAcademicIntelligencePage /> },
              { path: "/admin/academic-intelligence/:tab", element: <HodAcademicIntelligencePage /> },
              { path: "/admin/students", element: <HodStudentsPage /> },
              { path: "/admin/credential-import", element: <StudentCredentialImport /> },
              { path: "/admin/faculty", element: <HodFacultyPage /> },
              { path: "/admin/academic", element: <AdminImport /> },
              { path: "/admin/student-allocations", element: <HodAllocationsPage /> },
              { path: "/admin/mapping", element: <FacultyStudentMappingPage /> },
              { path: "/admin/live-labs", element: <AdminLiveLabs /> },
              { path: "/admin/internal-marks", element: <InternalMarksPage /> },
              { path: "/admin/language-analytics", element: <HodLanguageAnalytics /> },
              { path: "/admin/compiler-monitoring", element: <HodCompilerMonitoringPage /> },
              { path: "/admin/lab-records", element: <HodLabRecordsPage /> },
              { path: "/admin/submissions", element: <FacultySubmissions /> },
              { path: "/admin/marks", element: <MarksManagementPage /> },
              { path: "/admin/questions", element: <HodQuestionBankPage /> },
              { path: "/admin/question-bank", element: <HodQuestionBankPage /> },
              { path: "/admin/contribute-question", element: <ContributeQuestionPage /> },
              { path: "/admin/contests", element: <AdminContests /> },
              { path: "/admin/attendance", element: <AdminAttendance /> },
              { path: "/admin/violations", element: <AdminViolations /> },
              { path: "/admin/feedback", element: <AdminFeedback /> },
              { path: "/admin/battles", element: <AdminBattleManagementPage /> },
              { path: "/admin/battles/:battleId/details", element: <BattleDetailsPage /> },
              { path: "/admin/battles/questions", element: <AdminBattleQuestionBankPage /> },
              { path: "/admin/moderation", element: <DiscussionFeed /> },
              { path: "/admin/leaderboard", element: <UnifiedLeaderboardPage defaultTab="overall" /> },
              { path: "/admin/placement-leaderboard", element: <PlacementLeaderboardPage /> },
              { path: "/admin/reports", element: <HodReportsPage /> },
              { path: "/admin/audit-logs", element: <HodAuditLogsPage /> },
              { path: "/admin/settings", element: <AdminSettings /> },
              { path: "/admin/system-health", element: <AdminSystemHealth /> },
            ],
          },

          // Shared authenticated routes (Discussions & Notifications)
          { path: "/discussions", element: <DiscussionFeed /> },
          { path: "/discussions/create", element: <CreateDiscussion /> },
          { path: "/discussions/mine", element: <MyDiscussionsPage /> },
          { path: "/discussions/bookmarks", element: <MyBookmarksPage /> },
          { path: "/discussions/leaderboard", element: <UnifiedLeaderboardPage defaultTab="community" /> },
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
