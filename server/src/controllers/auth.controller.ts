import { Request, Response, NextFunction } from "express";
import {
  registerUser,
  loginUser,
  studentDobLogin as studentDobLoginService,
  refreshTokens,
  logoutUser,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  generateEmailVerificationToken,
} from "../services/auth.service";
import {
  validateRegistration as svcValidateRegistration,
  getLabs as svcGetLabs,
  registerUser as svcRegisterStudent,
} from "../services/registration.service";
import { handleZodError } from "../middleware/error";
import {
  registerSchema,
  loginSchema,
  studentDobSchema,
  resetPasswordSchema,
  requestResetSchema,
  verifyEmailSchema,
} from "../validators/auth.validator";
import { AuthRequest } from "../middleware/auth";
import { z } from "zod";

const validateRegistrationSchema = z.object({
  registrationNumber: z.string().min(1),
  year: z.preprocess(
    (val) => (typeof val === "string" ? parseInt(val, 10) : val),
    z.number().int().positive()
  ),
  semester: z.preprocess(
    (val) => (typeof val === "string" ? parseInt(val, 10) : val),
    z.number().int().positive()
  ),
  academicYear: z.string().min(1).default("2026-2027"),
});

const labsSchema = z.object({
  year: z.preprocess(
    (val) => (typeof val === "string" ? parseInt(val, 10) : val),
    z.number().int().positive()
  ),
  semester: z.preprocess(
    (val) => (typeof val === "string" ? parseInt(val, 10) : val),
    z.number().int().positive()
  ),
  registrationNumber: z.string().optional(),
});

export async function register(req: Request, res: Response, next: NextFunction) {
  try {
    const data = registerSchema.parse(req.body);
    const result = await svcRegisterStudent(data);
    res.status(201).json({
      success: true,
      data: {
        user: result.user,
        verificationPending: result.verificationPending,
      },
    });
  } catch (err) {
    next(err);
  }
}

export async function validateRegistrationHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = validateRegistrationSchema.parse({
      ...req.query,
      academicYear: req.query.academicYear || "2026-2027",
    });
    const result = await svcValidateRegistration(data);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getLaboratoriesHandler(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = labsSchema.parse(req.query);
    const result = await svcGetLabs({
      year: data.year,
      semester: data.semester,
      registrationNumber: data.registrationNumber,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

const EXPECTED_BACKEND_ROLE: Record<string, string> = {
  student: "STUDENT",
  faculty: "FACULTY",
  admin: "ADMIN",
};

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const data = loginSchema.parse(req.body);
    const authReq = req as AuthRequest;
    const result = await loginUser(
      data,
      (req.ip || "unknown") as string,
      req.get("User-Agent") || undefined
    );
    const user = result.user;

    // Never trust the frontend-selected role; verify against the backend.
    const claimedRole = data.role;
    if (claimedRole) {
      const expected = EXPECTED_BACKEND_ROLE[claimedRole];
      const isAdminMatch = claimedRole === "admin" && (user.role === "ADMIN" || user.role === "SUPER_ADMIN");
      if (user.role !== expected && !isAdminMatch) {
        res.clearCookie("accessToken");
        res.clearCookie("refreshToken");
        res.status(403).json({
          success: false,
          error: `This account is registered as ${user.role}. Please sign in as ${claimedRole === "student" ? "a student" : claimedRole === "faculty" ? "faculty" : "admin"}.`,
        });
        return;
      }
    }

    res.cookie("accessToken", result.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 15 * 60 * 1000,
    });
    res.cookie("refreshToken", result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({
      success: true,
      data: { user: result.user, token: result.accessToken },
    });
  } catch (err) {
    next(err);
  }
}

export async function studentDobLogin(
  req: Request,
  res: Response,
  next: NextFunction
) {
  try {
    const data = studentDobSchema.parse(req.body);
    const result = await studentDobLoginService({
      registrationNumber: data.registrationNumber,
      dateOfBirth: data.dateOfBirth,
      ipAddress: req.ip || "unknown",
      userAgent: req.get("User-Agent") || undefined,
    });

    res.cookie("accessToken", result.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 15 * 60 * 1000,
    });
    res.cookie("refreshToken", result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({
      success: true,
      data: { user: result.user, token: result.accessToken, student: result.student },
    });
  } catch (err) {
    next(err);
  }
}

export async function refresh(req: Request, res: Response, next: NextFunction) {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body.refreshToken;
    if (!refreshToken) {
      return next(new (require("../middleware/error").ApiError)("Refresh token required", 401));
    }
    const result = await refreshTokens(refreshToken);

    res.cookie("accessToken", result.accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 15 * 60 * 1000,
    });
    res.cookie("refreshToken", result.refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function logout(req: Request, res: Response, next: NextFunction) {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body.refreshToken;
    if (refreshToken) await logoutUser(refreshToken);

    res.clearCookie("accessToken");
    res.clearCookie("refreshToken");

    res.json({ success: true, message: "Logged out" });
  } catch (err) {
    next(err);
  }
}

export async function forgotPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const data = requestResetSchema.parse(req.body);
    const result = await requestPasswordReset(data.email);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function postResetPassword(req: Request, res: Response, next: NextFunction) {
  try {
    const data = resetPasswordSchema.parse(req.body);
    const result = await resetPassword(data.token, data.newPassword);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function postVerifyEmail(req: Request, res: Response, next: NextFunction) {
  try {
    const data = verifyEmailSchema.parse(req.body);
    const result = await verifyEmail(data.token);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function me(req: AuthRequest, res: Response, next: NextFunction) {
  try {
    if (!req.user) {
      return next(new (require("../middleware/error").ApiError)("Not authenticated", 401));
    }
    const user = await (require("../lib/prisma").prisma).user.findUnique({
      where: { id: req.user.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        registrationNumber: true,
        department: true,
        year: true,
        semester: true,
        section: true,
        collegeName: true,
        emailVerified: true,
        isSuspended: true,
        createdAt: true,
      },
    });
    if (!user) {
      return next(new (require("../middleware/error").ApiError)("User not found", 404));
    }
    res.json({ success: true, data: { user } });
  } catch (err) {
    next(err);
  }
}
