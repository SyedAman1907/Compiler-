import { Request, Response, NextFunction } from "express";
import {
  loginUser,
  studentDobLogin as studentDobLoginService,
  refreshTokens,
  logoutUser,
  requestPasswordReset,
  resetPassword,
  verifyEmail,
  changeUserPassword,
} from "../services/auth.service";
import { ApiError } from "../middleware/error";
import {
  loginSchema,
  studentDobSchema,
  resetPasswordSchema,
  requestResetSchema,
  verifyEmailSchema,
} from "../validators/auth.validator";
import { AuthRequest } from "../middleware/auth";
import { prisma } from "../lib/prisma";

const EXPECTED_BACKEND_ROLE: Record<string, string> = {
  faculty: "FACULTY",
  admin: "ADMIN",
};

export async function login(req: Request, res: Response, next: NextFunction) {
  try {
    const data = loginSchema.parse(req.body);
    const result = await loginUser(
      data,
      (req.ip || "unknown") as string,
      req.get("User-Agent") || undefined
    );
    const user = result.user;

    const claimedRole = data.role;
    if (claimedRole) {
      const expected = EXPECTED_BACKEND_ROLE[claimedRole];
      const isAdminMatch =
        claimedRole === "admin" && (user.role === "ADMIN" || user.role === "SUPER_ADMIN");
      if (user.role !== expected && !isAdminMatch) {
        res.clearCookie("accessToken");
        res.clearCookie("refreshToken");
        res.status(403).json({
          success: false,
          error: `This account is registered as ${user.role}. Please sign in on the ${user.role === "FACULTY" ? "Faculty" : "Admin / HOD"} tab.`,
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
      return next(new ApiError("Refresh token required", 401));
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
      return next(new ApiError("Not authenticated", 401));
    }
    const user = await prisma.user.findUnique({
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
        mustChangePassword: true,
        createdAt: true,
      },
    });
    if (!user) {
      return next(new ApiError("User not found", 404));
    }

    let student = null;
    if (user.role === "STUDENT" && user.registrationNumber) {
      student = await prisma.studentMaster.findUnique({
        where: { registrationNumber: user.registrationNumber },
        select: {
          id: true,
          registrationNumber: true,
          fullName: true,
          email: true,
          mobileNumber: true,
          department: true,
          academicYear: true,
          batch: true,
          year: true,
          semester: true,
          section: true,
          group: true,
          dobConfigured: true,
          profileCompleted: true,
          profileCompletedAt: true,
        },
      });
    }

    res.json({ success: true, data: { user, student } });
  } catch (err) {
    next(err);
  }
}

export async function postChangePassword(
  req: AuthRequest,
  res: Response,
  next: NextFunction
) {
  try {
    const currentPassword = String(req.body?.currentPassword || "");
    const newPassword = String(req.body?.newPassword || "");
    const data = await changeUserPassword(req.user!.id, currentPassword, newPassword);
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}
