import { Router } from "express";
import {
  login,
  studentDobLogin,
  refresh,
  logout,
  forgotPassword,
  postResetPassword,
  postVerifyEmail,
  postChangePassword,
  me,
} from "../controllers/auth.controller";
import { authenticate, requireAuth, ensureNotSuspended } from "../middleware/auth";
import { authRateLimiter } from "../middleware/rateLimit";

const router = Router();

// Public registration removed — student credentials are managed by HOD via Excel import
router.post("/login", authRateLimiter, login);
router.post("/student/dob-login", authRateLimiter, studentDobLogin);
router.post("/refresh", refresh);
router.post("/logout", logout);
router.post("/forgot-password", authRateLimiter, forgotPassword);
router.post("/reset-password", postResetPassword);
router.post("/verify-email", postVerifyEmail);
router.post("/change-password", authenticate, requireAuth, ensureNotSuspended, postChangePassword);

router.get("/me", authenticate, requireAuth, ensureNotSuspended, me);

export default router;
