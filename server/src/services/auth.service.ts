import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { signAccessToken, signRefreshToken, TokenPayload } from "./jwt.service";
import { ApiError } from "../middleware/error";
import { normalizeDob } from "../utils/dateNormalization";

export interface LoginInput {
  email?: string;
  loginId?: string;
  password: string;
  role?: "faculty" | "admin";
}

export async function loginUser(input: LoginInput, ipAddress?: string, userAgent?: string) {
  const identifier = (input.loginId || input.email || "").trim();
  if (!identifier) {
    throw new ApiError("Email or faculty ID is required", 400);
  }

  let user = await prisma.user.findFirst({
    where: {
      email: { equals: identifier, mode: "insensitive" },
      deletedAt: null,
    },
  });

  // If not found by email, check if it's a Faculty employeeId
  if (!user) {
    const faculty = await prisma.facultyMaster.findFirst({
      where: {
        employeeId: { equals: identifier, mode: "insensitive" },
        isActive: true,
      },
      select: { email: true },
    });
    if (faculty?.email) {
      user = await prisma.user.findFirst({
        where: {
          email: { equals: faculty.email, mode: "insensitive" },
          deletedAt: null,
        },
      });
    }
  }

  if (!user || !user.passwordHash) {
    // Timing-safe dummy hash check
    await argon2.hash("dummy-timing-guard");
    throw new ApiError("Invalid email/ID or password", 401);
  }

  if (user.role === "STUDENT") {
    throw new ApiError(
      "Students must sign in on the Student tab using Registration Number and Date of Birth.",
      403
    );
  }

  if (user.isSuspended || user.status === "SUSPENDED") {
    throw new ApiError("Your account has been suspended. Please contact the administrator.", 403);
  }

  const valid = await argon2.verify(user.passwordHash, input.password);
  if (!valid) {
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: "LOGIN_FAILED",
        resource: "User",
        resourceId: user.id,
        details: { ipAddress, userAgent, reason: "invalid_password" },
      },
    }).catch(() => {});
    throw new ApiError("Invalid email/ID or password", 401);
  }

  const payload: TokenPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
  };

  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      token: refreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: "LOGIN",
      resource: "User",
      resourceId: user.id,
      details: { ipAddress, userAgent, method: "PASSWORD" },
    },
  });

  const { passwordHash, ...userWithoutPassword } = user;

  return {
    user: userWithoutPassword,
    accessToken,
    refreshToken,
  };
}

export async function studentDobLogin(input: {
  registrationNumber: string;
  dateOfBirth: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  const registrationNumber = input.registrationNumber.trim().toUpperCase();
  const parsedDob = normalizeDob(input.dateOfBirth);

  if (!parsedDob.iso || !parsedDob.display) {
    throw new ApiError(
      parsedDob.error || "Invalid date of birth format. Use DD/MM/YYYY.",
      400
    );
  }

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber },
    select: {
      id: true,
      registrationNumber: true,
      fullName: true,
      email: true,
      mobileNumber: true,
      dobHash: true,
      dobConfigured: true,
      profileCompleted: true,
      profileCompletedAt: true,
      year: true,
      semester: true,
      section: true,
      group: true,
      department: true,
      academicYear: true,
      batch: true,
      isActive: true,
    },
  });

  if (!studentMaster) {
    await argon2.hash("dummy" + env.DOB_PEPPER);
    throw new ApiError("Invalid registration number or date of birth.", 401);
  }

  const { dobHash, dobConfigured, isActive } = studentMaster;
  if (!dobConfigured || !dobHash) {
    throw new ApiError(
      "Login credentials have not been configured for this registration number. Please contact your HOD or administrator.",
      401
    );
  }

  let valid = await argon2.verify(dobHash, parsedDob.iso + env.DOB_PEPPER);

  // Transparent backward compatibility for legacy DD/MM/YYYY hashes (e.g. seed-dob.ts)
  if (!valid && parsedDob.display) {
    const legacyValid = await argon2.verify(dobHash, parsedDob.display + env.DOB_PEPPER);
    if (legacyValid) {
      valid = true;
      const canonicalHash = await argon2.hash(parsedDob.iso + env.DOB_PEPPER);
      await prisma.studentMaster.update({
        where: { id: studentMaster.id },
        data: { dobHash: canonicalHash },
      });
    }
  }

  if (!valid) {
    throw new ApiError("Invalid registration number or date of birth.", 401);
  }

  if (!isActive) {
    throw new ApiError("Your student account is inactive or suspended. Please contact the administrator.", 403);
  }

  let user = await prisma.user.findUnique({
    where: { registrationNumber },
  });

  if (!user) {
    const disabledPasswordHash = await argon2.hash("disabled-dob-auth-" + registrationNumber);
    const preferredEmail =
      studentMaster.email || `${registrationNumber.toLowerCase()}@college.edu`;
    const emailConflict = await prisma.user.findUnique({
      where: { email: preferredEmail },
      select: { id: true },
    });
    const safeEmail = emailConflict
      ? `${registrationNumber.toLowerCase()}@student.cynex.edu`
      : preferredEmail;

    user = await prisma.user.create({
      data: {
        email: safeEmail,
        passwordHash: disabledPasswordHash,
        fullName: studentMaster.fullName,
        registrationNumber: studentMaster.registrationNumber,
        department: studentMaster.department || null,
        year: studentMaster.year,
        semester: studentMaster.semester,
        section: studentMaster.section || null,
        collegeName: null,
        role: "STUDENT",
        status: "ACTIVE",
        emailVerified: Boolean(studentMaster.email),
      },
    });
    await prisma.studentProfile.create({
      data: { userId: user.id },
    }).catch(() => {});
  }

  if (user.isSuspended || user.status === "SUSPENDED") {
    throw new ApiError("Your account has been suspended. Please contact the administrator.", 403);
  }

  const payload: TokenPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
  };

  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      token: refreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: "LOGIN",
      resource: "User",
      resourceId: user.id,
      details: { ipAddress: input.ipAddress, userAgent: input.userAgent, method: "DOB" },
    },
  });

  const { passwordHash, ...userWithoutPassword } = user;

  return {
    user: userWithoutPassword,
    accessToken,
    refreshToken,
    student: {
      id: studentMaster.id,
      registrationNumber: studentMaster.registrationNumber,
      fullName: studentMaster.fullName,
      email: studentMaster.email || null,
      mobileNumber: studentMaster.mobileNumber || null,
      year: studentMaster.year,
      semester: studentMaster.semester,
      section: studentMaster.section,
      group: studentMaster.group,
      department: studentMaster.department,
      academicYear: studentMaster.academicYear,
      batch: studentMaster.batch,
      dobConfigured,
      profileCompleted: Boolean(studentMaster.profileCompleted),
    },
  };
}

export async function refreshTokens(refreshToken: string) {
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(refreshToken, env.JWT_REFRESH_SECRET) as jwt.JwtPayload;
  } catch {
    throw new ApiError("Invalid refresh token", 401);
  }

  const stored = await prisma.refreshToken.findUnique({
    where: { token: refreshToken },
  });
  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    throw new ApiError("Refresh token expired or revoked", 401);
  }

  const user = await prisma.user.findUnique({
    where: { id: stored.userId },
  });
  if (!user || user.isSuspended || user.status === "SUSPENDED") {
    throw new ApiError("Account not found or suspended", 401);
  }

  await prisma.refreshToken.update({
    where: { id: stored.id },
    data: { revokedAt: new Date() },
  });

  const tokenPayload: TokenPayload = {
    userId: user.id,
    email: user.email,
    role: user.role,
  };

  const accessToken = signAccessToken(tokenPayload);
  const newRefreshToken = signRefreshToken(tokenPayload);

  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      token: newRefreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    },
  });

  return { accessToken, refreshToken: newRefreshToken };
}

export async function logoutUser(refreshToken: string) {
  await prisma.refreshToken.updateMany({
    where: { token: refreshToken },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllUserSessions(userId: string) {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function requestPasswordReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || user.role === "STUDENT") {
    return { message: "If the email exists, a reset link will be sent." };
  }

  const resetToken = jwt.sign(
    { userId: user.id, type: "password_reset" },
    env.JWT_ACCESS_SECRET,
    { expiresIn: "1h" }
  );

  await prisma.notification.create({
    data: {
      userId: user.id,
      type: "INFO",
      title: "Password Reset Requested",
      content: `Use token ${resetToken} to reset your password.`,
    },
  });

  return { message: "If the email exists, a reset link will be sent.", resetToken };
}

export async function resetPassword(token: string, newPassword: string) {
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as jwt.JwtPayload;
  } catch {
    throw new ApiError("Invalid or expired reset token", 401);
  }

  const userId = (payload as { userId: string }).userId;
  const passwordHash = await argon2.hash(newPassword);

  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash },
  });

  await prisma.refreshToken.updateMany({
    where: { userId },
    data: { revokedAt: new Date() },
  });

  return { message: "Password reset successful" };
}

export async function verifyEmail(token: string) {
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as jwt.JwtPayload;
  } catch {
    throw new ApiError("Invalid or expired verification token", 401);
  }

  const userId = (payload as { userId: string }).userId;

  await prisma.user.update({
    where: { id: userId },
    data: { emailVerified: true, status: "ACTIVE" },
  });

  return { message: "Email verified successfully" };
}

export async function generateEmailVerificationToken(userId: string) {
  return jwt.sign({ userId, type: "email_verification" }, env.JWT_ACCESS_SECRET, {
    expiresIn: "24h",
  });
}

export async function changeUserPassword(userId: string, currentPassword: string, newPassword: string) {
  if (!currentPassword || !newPassword) {
    throw new ApiError("Current password and new password are required", 400);
  }
  if (newPassword.length < 8) {
    throw new ApiError("New password must be at least 8 characters long", 400);
  }
  if (currentPassword === newPassword) {
    throw new ApiError("New password must be different from your temporary password", 400);
  }

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, passwordHash: true, deletedAt: true },
  });
  if (!user || user.deletedAt || !user.passwordHash) {
    throw new ApiError("Account not found", 404);
  }

  const valid = await argon2.verify(user.passwordHash, currentPassword);
  if (!valid) {
    throw new ApiError("Current password is incorrect", 401);
  }

  const passwordHash = await argon2.hash(newPassword);
  await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, mustChangePassword: false },
  });

  await prisma.auditLog.create({
    data: {
      actorId: userId,
      action: "PASSWORD_CHANGED",
      resource: "User",
      resourceId: userId,
    },
  }).catch(() => {});

  return { message: "Password updated successfully", mustChangePassword: false };
}
