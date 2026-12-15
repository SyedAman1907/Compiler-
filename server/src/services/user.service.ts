import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export async function getUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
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
      studentProfile: true,
      clubMemberships: { include: { club: true } },
    },
  });
  if (!user) throw new ApiError("User not found", 404);
  return user;
}

export async function updateUserProfile(userId: string, data: {
  fullName?: string;
  department?: string;
  year?: number;
  semester?: number;
  section?: string;
  collegeName?: string;
  bio?: string;
}) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new ApiError("User not found", 404);

  const profileData: any = {};
  if (data.fullName !== undefined) profileData.fullName = data.fullName;
  if (data.department !== undefined) profileData.department = data.department;
  if (data.year !== undefined) profileData.year = data.year;
  if (data.semester !== undefined) profileData.semester = data.semester;
  if (data.section !== undefined) profileData.section = data.section;
  if (data.collegeName !== undefined) profileData.collegeName = data.collegeName;

  const updated = await prisma.user.update({
    where: { id: userId },
    data: profileData,
    select: {
      id: true, email: true, fullName: true, role: true, registrationNumber: true,
      department: true, year: true, semester: true, section: true, collegeName: true,
    },
  });

  if (data.bio !== undefined) {
    await prisma.studentProfile.upsert({
      where: { userId },
      create: { userId, bio: data.bio },
      update: { bio: data.bio },
    });
  }

  return updated;
}

export async function listUsers(filter: {
  role?: string;
  status?: string;
  page?: number;
  limit?: number;
  search?: string;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: any = {};
  if (filter.role) where.role = filter.role;
  if (filter.status) where.status = filter.status;
  if (filter.search) {
    where.OR = [
      { fullName: { contains: filter.search, mode: "insensitive" } },
      { email: { contains: filter.search, mode: "insensitive" } },
      { registrationNumber: { contains: filter.search, mode: "insensitive" } },
    ];
  }

  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
      select: {
        id: true, email: true, fullName: true, role: true, status: true,
        registrationNumber: true, department: true, year: true, section: true,
        isSuspended: true, createdAt: true,
      },
    }),
    prisma.user.count({ where }),
  ]);

  return { users, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function suspendUser(userId: string, actorId: string, reason: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { isSuspended: true, suspensionReason: reason, suspendedAt: new Date(), suspendedBy: actorId },
  });
}

export async function unsuspendUser(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { isSuspended: false, suspensionReason: null, suspendedAt: null, suspendedBy: null },
  });
}
