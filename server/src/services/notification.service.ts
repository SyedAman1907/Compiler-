import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export async function listNotifications(userId: string, filter: {
  unreadOnly?: boolean;
  page?: number;
  limit?: number;
}) {
  const page = filter.page || 1;
  const limit = Math.min(filter.limit || 20, 100);
  const skip = (page - 1) * limit;

  const where: any = { userId };
  if (filter.unreadOnly) where.isRead = false;

  const [notifications, total] = await Promise.all([
    prisma.notification.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: "desc" },
    }),
    prisma.notification.count({ where }),
  ]);

  return { notifications, total, page, limit, totalPages: Math.ceil(total / limit) };
}

export async function markRead(notificationId: string, userId: string) {
  const notification = await prisma.notification.findUnique({ where: { id: notificationId } });
  if (!notification) throw new ApiError("Notification not found", 404);
  if (notification.userId !== userId) throw new ApiError("Not authorized", 403);
  return prisma.notification.update({ where: { id: notificationId }, data: { isRead: true } });
}

export async function markAllRead(userId: string) {
  return prisma.notification.updateMany({ where: { userId, isRead: false }, data: { isRead: true } });
}

export async function createNotification(userId: string, data: {
  type: string;
  title: string;
  content: string;
  link?: string;
}) {
  return prisma.notification.create({ data: { userId, type: data.type as any, title: data.title, content: data.content, link: data.link || null } });
}
