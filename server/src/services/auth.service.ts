import argon2 from "argon2";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { signAccessToken, signRefreshToken, TokenPayload } from "./jwt.service";
import { ApiError } from "../middleware/error";

export interface RegisterInput {
  registrationNumber: string;
  academicYear: string;
  semester: number;
  email: string;
  password: string;
  role?: string;
}

export interface LoginInput {
  email?: string;
  registrationNumber?: string;
  password: string;
}

export async function registerUser(input: RegisterInput) {
  const registrationNumber = input.registrationNumber.trim().toUpperCase();

  // Step 1: Look up the official student record
  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber },
    include: {
      allocations: {
        where: {
          academicYear: input.academicYear,
          year: input.semester ? 3 : 3,
          semester: input.semester,
          isActive: true,
        },
        include: {
          faculty: {
            select: {
              id: true,
              employeeId: true,
              fullName: true,
              email: true,
              title: true,
            },
          },
        },
      },
    },
  });

  if (!studentMaster) {
    throw new ApiError(
      "Registration number not found in official student records. Please contact the administrator.",
      404
    );
  }

  // Step 2: Validate academic year and semester
  if (
    studentMaster.academicYear !== input.academicYear ||
    studentMaster.year !== 3 ||
    studentMaster.semester !== input.semester
  ) {
    throw new ApiError(
      "Selected year and semester do not match your official academic records.",
      422
    );
  }

  // Step 3: Check for existing account
  const existing = await prisma.user.findFirst({
    where: {
      OR: [{ email: input.email }, { registrationNumber }],
    },
  });
  if (existing) {
    throw new ApiError("Email or registration number already registered", 409);
  }

  // Step 4: Validate laboratory allocations exist
  if (!studentMaster.allocations || studentMaster.allocations.length === 0) {
    throw new ApiError(
      "Laboratory allocation is incomplete. Please contact the administrator.",
      422
    );
  }

  // Step 5: Transactional registration
  const result = await prisma.$transaction(async (tx) => {
    const passwordHash = await argon2.hash(input.password);

    const user = await tx.user.create({
      data: {
        email: input.email,
        passwordHash,
        fullName: studentMaster.fullName,
        registrationNumber: studentMaster.registrationNumber,
        department: studentMaster.department || null,
        year: studentMaster.year,
        semester: studentMaster.semester,
        section: studentMaster.section || null,
        collegeName: null,
        role: "STUDENT",
        status: "PENDING_VERIFICATION",
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        status: true,
        registrationNumber: true,
        emailVerified: true,
        createdAt: true,
      },
    });

    // Link student profile
    await tx.studentProfile.create({
      data: { userId: user.id },
    });

    return user;
  });

  return { user: result };
}

export async function loginUser(input: LoginInput, ipAddress?: string, userAgent?: string) {
  const where = input.registrationNumber
    ? { registrationNumber: input.registrationNumber }
    : { email: input.email };

  const user = await prisma.user.findFirst({
    where,
  });
  if (!user || !user.passwordHash) {
    throw new ApiError("Invalid credentials", 401);
  }
  if (user.isSuspended) {
    throw new ApiError("Account is suspended", 403);
  }

  const valid = await argon2.verify(user.passwordHash, input.password);
  if (!valid) {
    throw new ApiError("Invalid email or password", 401);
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
      details: { ipAddress, userAgent },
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
  const dateOfBirth = input.dateOfBirth.trim();

  const studentMaster = await prisma.studentMaster.findUnique({
    where: { registrationNumber },
    select: {
      id: true,
      registrationNumber: true,
      fullName: true,
      email: true,
      dobHash: true,
      dobConfigured: true,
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
    throw new ApiError("Invalid registration number or date of birth", 401);
  }

  const { dobHash, dobConfigured, isActive } = studentMaster;
  if (!dobConfigured || !dobHash) {
    throw new ApiError("Invalid registration number or date of birth", 401);
  }

  const valid = await argon2.verify(dobHash, dateOfBirth + env.DOB_PEPPER);
  if (!valid) {
    throw new ApiError("Invalid registration number or date of birth", 401);
  }

  if (!isActive) {
    throw new ApiError("Account is suspended or inactive", 403);
  }

  // Find or create linked User account
  // Students authenticate via DOB, not password. Store a disabled placeholder hash.
  const disabledPasswordHash = await argon2.hash("disabled-dob-auth");

  let user = await prisma.user.findUnique({
    where: { registrationNumber },
  });

  if (!user) {
    user = await prisma.user.create({
      data: {
        email: studentMaster.email || `${registrationNumber.toLowerCase()}@college.edu`,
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
        emailVerified: true,
      },
    });
    await prisma.studentProfile.create({
      data: { userId: user.id },
    });
  }

  if (user.isSuspended) {
    throw new ApiError("Account is suspended", 403);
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
      year: studentMaster.year,
      semester: studentMaster.semester,
      section: studentMaster.section,
      group: studentMaster.group,
      department: studentMaster.department,
      academicYear: studentMaster.academicYear,
      batch: studentMaster.batch,
      dobConfigured,
      profileCompleted: false,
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
  if (!user || user.isSuspended) {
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

export async function requestPasswordReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) return { message: "If the email exists, a reset link will be sent." };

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
