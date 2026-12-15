import { Router } from "express";
import {
  login,
  studentDobLogin,
  refresh,
  logout,
  forgotPassword,
  postResetPassword,
  postVerifyEmail,
  me,
  validateRegistrationHandler as validateRegistration,
  getLaboratoriesHandler as getLaboratories,
} from "../controllers/auth.controller";
import { authenticate, requireAuth, ensureNotSuspended } from "../middleware/auth";
import { authRateLimiter, rateLimiter } from "../middleware/rateLimit";

const router = Router();

// Public registration removed - credentials are managed by HOD via Excel import
router.post("/login", authRateLimiter, login);
router.post("/student/dob-login", authRateLimiter, studentDobLogin);
router.post("/refresh", refresh);
router.post("/logout", logout);
router.post("/forgot-password", authRateLimiter, forgotPassword);
router.post("/reset-password", postResetPassword);
router.post("/verify-email", postVerifyEmail);

// Laboratory assignments from academic configuration
router.get("/laboratories", rateLimiter, getLaboratories);

router.get("/me", authenticate, requireAuth, ensureNotSuspended, me);

export default router;
