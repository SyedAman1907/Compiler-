import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export async function createClub(data: { name: string; description?: string; bannerUrl?: string; collegeName?: string }, actorId: string) {
  const slug = data.name.toLowerCase().replace(/\s+/g, "-");
  const club = await prisma.club.create({
    data: { name: data.name, slug, description: data.description, bannerUrl: data.bannerUrl, collegeName: data.collegeName },
  });
  await prisma.clubMembership.create({ data: { userId: actorId, clubId: club.id, role: "FOUNDER" } });
  return club;
}

export async function listClubs(filter: { page?: number; limit?: number; search?: string }) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;
  const where: any = {};
  if (filter.search) {
    where.OR = [{ name: { contains: filter.search, mode: "insensitive" } }, { collegeName: { contains: filter.search, mode: "insensitive" } }];
  }
  const [clubs, total] = await Promise.all([
    prisma.club.findMany({ where, skip, take: limit, orderBy: { createdAt: "desc" } }),
    prisma.club.count({ where }),
  ]);
  return { clubs, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function getClub(clubId: string) {
  const club = await prisma.club.findUnique({ where: { id: clubId }, include: { _count: { select: { members: true, contests: true } } } });
  if (!club) throw new ApiError("Club not found", 404);
  return club;
}

export async function joinClub(clubId: string, userId: string) {
  const existing = await prisma.clubMembership.findFirst({ where: { clubId, userId } });
  if (existing) throw new ApiError("Already a member of this club", 409);
  return prisma.clubMembership.create({ data: { clubId, userId } });
}
