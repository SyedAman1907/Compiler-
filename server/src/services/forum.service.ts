import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export interface TopicSummary {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  type: string;
  status: string;
  authorId: string;
  authorType: string;
  authorRegistrationNumber: string | null;
  authorName: string | null;
  categoryId: string | null;
  categoryName: string | null;
  viewCount: number;
  upvoteCount: number;
  answerCount: number;
  isPinned: boolean;
  isLocked: boolean;
  isHidden: boolean;
  createdAt: Date;
  lastActivityAt: Date;
}

export interface TopicDetail {
  id: string;
  title: string;
  content: string;
  excerpt: string | null;
  type: string;
  status: string;
  authorId: string;
  authorType: string;
  authorRegistrationNumber: string | null;
  authorName: string | null;
  problemId: string | null;
  programmingLanguage: string | null;
  timeComplexity: string | null;
  spaceComplexity: string | null;
  isPinned: boolean;
  isLocked: boolean;
  isHidden: boolean;
  viewCount: number;
  upvoteCount: number;
  answerCount: number;
  categoryId: string | null;
  categoryName: string | null;
  tags: Array<{ id: string; name: string; slug: string }>;
  createdAt: Date;
  updatedAt: Date;
  lastActivityAt: Date;
  myUpvote: boolean;
  myBookmark: boolean;
  acceptedAnswerId: string | null;
}

export interface AnswerSummary {
  id: string;
  content: string;
  authorId: string;
  authorType: string;
  authorRegistrationNumber: string | null;
  authorName: string | null;
  isAccepted: boolean;
  isVerified: boolean;
  verifiedBy: string | null;
  verifiedByName: string | null;
  upvoteCount: number;
  myUpvote: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export async function listCategories() {
  return prisma.forumCategory.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: "asc" },
    select: { id: true, name: true, slug: true, description: true, color: true, sortOrder: true },
  });
}

export async function listTopics({
  page = 1,
  limit = 20,
  category,
  search,
  sort = "latest",
  userId,
}: {
  page?: number;
  limit?: number;
  category?: string;
  search?: string;
  sort?: string;
  userId?: string;
}) {
  const pageNum = Math.max(1, page);
  const take = Math.min(Math.max(1, limit), 100);
  const skip = (pageNum - 1) * take;

  const where: any = {
    status: "PUBLISHED",
    isHidden: false,
  };
  if (category) where.categoryId = category;
  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { content: { contains: search, mode: "insensitive" } },
      { authorRegistrationNumber: { contains: search, mode: "insensitive" } },
      { authorName: { contains: search, mode: "insensitive" } },
    ];
  }

  let orderBy: any[] = [{ lastActivityAt: "desc" }];
  if (sort === "most-upvoted" || sort === "top") {
    orderBy = [{ upvoteCount: "desc" }, { lastActivityAt: "desc" }];
  } else if (sort === "most-answered") {
    orderBy = [{ answerCount: "desc" }, { lastActivityAt: "desc" }];
  } else if (sort === "unanswered") {
    where.answerCount = 0;
    orderBy = [{ createdAt: "desc" }];
  } else if (sort === "trending") {
    orderBy = [{ upvoteCount: "desc" }, { answerCount: "desc" }, { viewCount: "desc" }];
  } else if (sort === "faculty-verified") {
    where.answers = { some: { isVerified: true } };
    orderBy = [{ lastActivityAt: "desc" }];
  }
  const orderByArray: any[] = [{ isPinned: "desc" }, ...orderBy];

  const [topics, total] = await Promise.all([
    prisma.forumTopic.findMany({
      where,
      skip,
      take,
      orderBy: orderByArray,
      select: {
        id: true, title: true, slug: true, excerpt: true, type: true, status: true,
        authorId: true, authorType: true, authorRegistrationNumber: true, authorName: true,
        categoryId: true, viewCount: true, upvoteCount: true, answerCount: true,
        isPinned: true, isLocked: true, isHidden: true, createdAt: true, lastActivityAt: true,
        category: { select: { id: true, name: true } },
      },
    }),
    prisma.forumTopic.count({ where }),
  ]);

  // Compute my upvotes and bookmarks if userId provided
  let myUpvotes = new Set<string>();
  let myBookmarks = new Set<string>();
  if (userId) {
    const votes = await prisma.forumVote.findMany({
      where: { userId, targetType: "TOPIC" },
      select: { targetId: true },
    });
    votes.forEach((v) => myUpvotes.add(v.targetId));
    const marks = await prisma.forumBookmark.findMany({
      where: { userId },
      select: { topicId: true },
    });
    marks.forEach((m) => myBookmarks.add(m.topicId));
  }

  // Resolve verified author identities for any topic missing denormalized authorName
  const missingAuthorIds = Array.from(
    new Set(topics.filter((t) => !t.authorName && t.authorId).map((t) => t.authorId))
  );
  const resolvedAuthors = missingAuthorIds.length
    ? await prisma.user.findMany({
        where: { id: { in: missingAuthorIds } },
        select: { id: true, fullName: true, registrationNumber: true, role: true },
      })
    : [];
  const authorMap = new Map(resolvedAuthors.map((u) => [u.id, u]));

  const data: TopicSummary[] = topics.map((t) => {
    const resolved = authorMap.get(t.authorId);
    return {
      id: t.id,
      title: t.title,
      slug: t.slug,
      excerpt: t.excerpt || "",
      type: t.type,
      status: t.status,
      authorId: t.authorId,
      authorType: resolved?.role || t.authorType,
      authorRegistrationNumber: t.authorRegistrationNumber || resolved?.registrationNumber || null,
      authorName: t.authorName || resolved?.fullName || "Verified Member",
    categoryId: t.categoryId,
    categoryName: t.category?.name || null,
    viewCount: t.viewCount,
    upvoteCount: t.upvoteCount,
    answerCount: t.answerCount,
    isPinned: t.isPinned,
    isLocked: t.isLocked,
    isHidden: t.isHidden,
      createdAt: t.createdAt,
      lastActivityAt: t.lastActivityAt,
    };
  });

  return { topics: data, total, page: pageNum, limit: take, totalPages: Math.ceil(total / take) };
}

export async function getTopicDetail(topicId: string, userId?: string) {
  const topic = await prisma.forumTopic.findUnique({
    where: { id: topicId },
    include: {
      category: { select: { id: true, name: true } },
    },
  });
  if (!topic) throw new ApiError("Discussion not found", 404);
  if (topic.isHidden) throw new ApiError("Discussion not found", 404);

  // Increment view count
  await prisma.forumTopic.update({
    where: { id: topicId },
    data: { viewCount: { increment: 1 } },
  });

  const answers = await prisma.forumAnswer.findMany({
    where: { topicId },
    orderBy: [{ isAccepted: "desc" }, { isVerified: "desc" }, { upvoteCount: "desc" }, { createdAt: "asc" }],
    select: {
      id: true, content: true, authorId: true, authorType: true,
      authorRegistrationNumber: true, authorName: true, isAccepted: true, isVerified: true,
      verifiedBy: true, verifiedByName: true, upvoteCount: true, createdAt: true, updatedAt: true,
    },
  });

  let myUpvote = false;
  let myBookmark = false;
  if (userId) {
    const vote = await prisma.forumVote.findUnique({
      where: { userId_targetType_targetId: { userId, targetType: "TOPIC", targetId: topicId } },
    });
    myUpvote = Boolean(vote);
    const mark = await prisma.forumBookmark.findUnique({
      where: { userId_topicId: { userId, topicId } },
    });
    myBookmark = Boolean(mark);
    // mark my upvotes on answers
    const answerIds = answers.map((a) => a.id);
    const avotes = await prisma.forumVote.findMany({
      where: { userId, targetType: "ANSWER", targetId: { in: answerIds } },
      select: { targetId: true },
    });
    const avoteSet = new Set(avotes.map((v) => v.targetId));
    answers.forEach((a) => { (a as any).myUpvote = avoteSet.has(a.id); });
  } else {
    answers.forEach((a) => { (a as any).myUpvote = false; });
  }

  const detail: TopicDetail = {
    id: topic.id,
    title: topic.title,
    content: topic.content,
    excerpt: topic.excerpt,
    type: topic.type,
    status: topic.status,
    authorId: topic.authorId,
    authorType: topic.authorType,
    authorRegistrationNumber: topic.authorRegistrationNumber,
    authorName: topic.authorName,
    problemId: topic.problemId,
    programmingLanguage: topic.programmingLanguage,
    timeComplexity: topic.timeComplexity,
    spaceComplexity: topic.spaceComplexity,
    isPinned: topic.isPinned,
    isLocked: topic.isLocked,
    isHidden: topic.isHidden,
    viewCount: topic.viewCount + 1,
    upvoteCount: topic.upvoteCount,
    answerCount: topic.answerCount,
    categoryId: topic.categoryId,
    categoryName: topic.category?.name || null,
    tags: [],
    createdAt: topic.createdAt,
    updatedAt: topic.updatedAt,
    lastActivityAt: topic.lastActivityAt,
    myUpvote,
    myBookmark,
    acceptedAnswerId: topic.acceptedAnswerId,
  };

  const answerData: AnswerSummary[] = answers.map((a: any) => ({
    id: a.id,
    content: a.content,
    authorId: a.authorId,
    authorType: a.authorType,
    authorRegistrationNumber: a.authorRegistrationNumber,
    authorName: a.authorName,
    isAccepted: a.isAccepted,
    isVerified: a.isVerified,
    verifiedBy: a.verifiedBy,
    verifiedByName: a.verifiedByName,
    upvoteCount: a.upvoteCount,
    myUpvote: a.myUpvote,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  }));

  return { topic: detail, answers: answerData };
}

export async function createTopic({
  authorId,
  authorType,
  authorRegistrationNumber,
  authorName,
  title,
  content,
  type,
  categoryId,
  problemId,
  programmingLanguage,
  timeComplexity,
  spaceComplexity,
  tags = [],
}: {
  authorId: string;
  authorType: string;
  authorRegistrationNumber: string | null;
  authorName: string | null;
  title: string;
  content: string;
  type: string;
  categoryId?: string;
  problemId?: string;
  programmingLanguage?: string;
  timeComplexity?: string;
  spaceComplexity?: string;
  tags?: string[];
}) {
  const slug = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now()}`;
  const excerpt = content.replace(/[^\w\s]/gi, "").trim().slice(0, 160);

  return prisma.$transaction(async (tx) => {
    const topic = await tx.forumTopic.create({
      data: {
        title,
        slug,
        content,
        excerpt,
        type: type as any,
        authorId,
        authorType,
        authorRegistrationNumber,
        authorName,
        categoryId,
        problemId,
        programmingLanguage,
        timeComplexity,
        spaceComplexity,
      },
    });

    return topic;
  });
}

export async function upvoteTarget({
  userId,
  targetType,
  targetId,
}: {
  userId: string;
  targetType: "TOPIC" | "ANSWER" | "COMMENT";
  targetId: string;
}) {
  return prisma.$transaction(async (tx) => {
    let authorId: string | null = null;
    if (targetType === "TOPIC") {
      const t = await tx.forumTopic.findUnique({ where: { id: targetId }, select: { id: true, authorId: true } });
      if (!t) throw new ApiError("Topic not found", 404);
      authorId = t.authorId;
    } else if (targetType === "ANSWER") {
      const a = await tx.forumAnswer.findUnique({ where: { id: targetId }, select: { id: true, authorId: true } });
      if (!a) throw new ApiError("Answer not found", 404);
      authorId = a.authorId;
    }

    const where = { userId_targetType_targetId: { userId, targetType, targetId } };
    const existing = await tx.forumVote.findUnique({ where });
    let voted = false;
    let upvoteCount = 0;

    if (existing) {
      await tx.forumVote.delete({ where });
      if (targetType === "TOPIC") {
        const updated = await tx.forumTopic.update({
          where: { id: targetId },
          data: { upvoteCount: { decrement: 1 } },
          select: { upvoteCount: true },
        });
        upvoteCount = Math.max(0, updated.upvoteCount);
      } else if (targetType === "ANSWER") {
        const updated = await tx.forumAnswer.update({
          where: { id: targetId },
          data: { upvoteCount: { decrement: 1 } },
          select: { upvoteCount: true },
        });
        upvoteCount = Math.max(0, updated.upvoteCount);
      }
      if (authorId && authorId !== userId) {
        await tx.communityPointsLedger.create({
          data: { userId: authorId, userType: "STUDENT", action: "UNVOTE", points: -2, referenceType: targetType, referenceId: targetId },
        });
      }
      voted = false;
    } else {
      await tx.forumVote.create({ data: { userId, targetType, targetId } });
      if (targetType === "TOPIC") {
        const updated = await tx.forumTopic.update({
          where: { id: targetId },
          data: { upvoteCount: { increment: 1 } },
          select: { upvoteCount: true },
        });
        upvoteCount = updated.upvoteCount;
      } else if (targetType === "ANSWER") {
        const updated = await tx.forumAnswer.update({
          where: { id: targetId },
          data: { upvoteCount: { increment: 1 } },
          select: { upvoteCount: true },
        });
        upvoteCount = updated.upvoteCount;
      }
      if (authorId && authorId !== userId) {
        await tx.communityPointsLedger.create({
          data: { userId: authorId, userType: "STUDENT", action: "UPVOTE", points: 2, referenceType: targetType, referenceId: targetId },
        });
      }
      voted = true;
    }

    return { voted, upvoteCount };
  });
}

export async function bookmarkTopic({ userId, topicId }: { userId: string; topicId: string }) {
  const topic = await prisma.forumTopic.findUnique({ where: { id: topicId }, select: { id: true } });
  if (!topic) throw new ApiError("Topic not found", 404);
  const where = { userId_topicId: { userId, topicId } };
  const existing = await prisma.forumBookmark.findUnique({ where });
  if (existing) {
    await prisma.forumBookmark.delete({ where });
    return { bookmarked: false };
  }
  await prisma.forumBookmark.create({ data: { userId, topicId } });
  return { bookmarked: true };
}

export async function createAnswer({
  topicId,
  authorId,
  authorType,
  authorRegistrationNumber,
  authorName,
  content,
}: {
  topicId: string;
  authorId: string;
  authorType: string;
  authorRegistrationNumber: string | null;
  authorName: string | null;
  content: string;
}) {
  const topic = await prisma.forumTopic.findUnique({
    where: { id: topicId },
    select: { id: true, status: true },
  });
  if (!topic) throw new ApiError("Topic not found", 404);
  if (topic.status === "LOCKED") throw new ApiError("Discussion is locked", 403);

  const answer = await prisma.forumAnswer.create({
    data: { topicId, content, authorId, authorType, authorRegistrationNumber, authorName },
  });

  await prisma.forumTopic.update({
    where: { id: topicId },
    data: { answerCount: { increment: 1 }, lastActivityAt: new Date() },
  });

  return answer;
}

export async function acceptAnswer({ answerId, userId }: { answerId: string; userId: string }) {
  const answer = await prisma.forumAnswer.findUnique({
    where: { id: answerId },
    include: { topic: true },
  });
  if (!answer) throw new ApiError("Answer not found", 404);
  if (answer.topic.authorId !== userId) throw new ApiError("Only the discussion author can accept an answer", 403);

  // Unset previous accepted
  await prisma.forumAnswer.updateMany({
    where: { topicId: answer.topicId, isAccepted: true },
    data: { isAccepted: false },
  });

  const updated = await prisma.forumAnswer.update({
    where: { id: answerId },
    data: { isAccepted: true },
  });

  // Community points for answer accepted
  await prisma.communityPointsLedger.create({
    data: { userId: answer.authorId, userType: answer.authorType, action: "ANSWER_ACCEPTED", points: 10, referenceType: "ANSWER", referenceId: answerId },
  });

  return updated;
}

export async function verifyAnswer({ answerId, facultyId, facultyName }: { answerId: string; facultyId: string; facultyName: string }) {
  const answer = await prisma.forumAnswer.findUnique({ where: { id: answerId }, include: { topic: true } });
  if (!answer) throw new ApiError("Answer not found", 404);

  const updated = await prisma.forumAnswer.update({
    where: { id: answerId },
    data: { isVerified: true, verifiedBy: facultyId, verifiedAt: new Date(), verifiedByName: facultyName },
  });

  await prisma.communityPointsLedger.create({
    data: { userId: answer.authorId, userType: answer.authorType, action: "ANSWER_VERIFIED", points: 15, referenceType: "ANSWER", referenceId: answerId },
  });

  return updated;
}

export async function listMyTopics({ userId }: { userId: string }) {
  return prisma.forumTopic.findMany({
    where: { authorId: userId, isHidden: false, status: "PUBLISHED" },
    orderBy: { lastActivityAt: "desc" },
    select: {
      id: true, title: true, slug: true, status: true, type: true,
      upvoteCount: true, answerCount: true, createdAt: true, lastActivityAt: true,
      category: { select: { name: true } },
    },
  });
}

export async function listMyBookmarks({ userId }: { userId: string }) {
  const bookmarks = await prisma.forumBookmark.findMany({
    where: { userId, topic: { isHidden: false, status: "PUBLISHED" } },
    orderBy: { createdAt: "desc" },
    include: {
      topic: {
        select: {
          id: true, title: true, slug: true, status: true, type: true,
          upvoteCount: true, answerCount: true, createdAt: true, lastActivityAt: true,
          authorName: true, authorRegistrationNumber: true,
          category: { select: { name: true } },
        },
      },
    },
  });
  return bookmarks.map((b) => b.topic);
}

export async function getCommunityLeaderboard({ userId, role }: { userId: string; role: string }) {
  const grouped = await prisma.communityPointsLedger.groupBy({
    by: ["userId"],
    _sum: { points: true },
    orderBy: { _sum: { points: "desc" } },
  });

  const userIds = grouped.map((g) => g.userId);
  const users = await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, fullName: true, registrationNumber: true, role: true },
  });
  const userMap = new Map(users.map((u) => [u.id, u]));

  const ranked = grouped.map((g, idx) => {
    const u = userMap.get(g.userId);
    return {
      rank: idx + 1,
      userId: g.userId,
      fullName: u?.fullName || "Student",
      registrationNumber: u?.registrationNumber || null,
      role: u?.role || "STUDENT",
      points: g._sum.points || 0,
    };
  });

  const isStaff = role === "FACULTY" || role === "ADMIN" || role === "SUPER_ADMIN";
  const top = isStaff ? ranked.slice(0, 100) : ranked.slice(0, 5);
  const myEntry = ranked.find((r) => r.userId === userId) || null;

  return { top, myEntry, totalContributors: ranked.length };
}

export async function updateTopic({
  topicId,
  userId,
  role,
  title,
  content,
}: {
  topicId: string;
  userId: string;
  role: string;
  title?: string;
  content?: string;
}) {
  const topic = await prisma.forumTopic.findUnique({ where: { id: topicId } });
  if (!topic || topic.isHidden) throw new ApiError("Discussion not found", 404);
  const isAdmin = role === "ADMIN" || role === "SUPER_ADMIN";
  if (topic.authorId !== userId && !isAdmin) {
    throw new ApiError("You can only edit your own discussions", 403);
  }
  return prisma.forumTopic.update({
    where: { id: topicId },
    data: {
      ...(title?.trim() ? { title: title.trim() } : {}),
      ...(content?.trim() ? { content: content.trim(), excerpt: content.trim().slice(0, 180) } : {}),
    },
  });
}

export async function softDeleteTopic({
  topicId,
  userId,
  role,
  reason,
}: {
  topicId: string;
  userId: string;
  role: string;
  reason?: string;
}) {
  const topic = await prisma.forumTopic.findUnique({ where: { id: topicId } });
  if (!topic || topic.isHidden) throw new ApiError("Discussion not found", 404);

  const isModerator = role === "FACULTY" || role === "ADMIN" || role === "SUPER_ADMIN";
  if (topic.authorId !== userId && !isModerator) {
    throw new ApiError("You can only delete your own discussions", 403);
  }
  if (topic.authorId !== userId && isModerator && !reason?.trim()) {
    throw new ApiError("A moderation reason is required to delete another user's discussion", 400);
  }

  await prisma.forumTopic.update({
    where: { id: topicId },
    data: { isHidden: true, status: "HIDDEN" },
  });

  await prisma.auditLog.create({
    data: {
      actorId: userId,
      action: "FORUM_TOPIC_DELETED",
      resource: "ForumTopic",
      resourceId: topicId,
      details: {
        title: topic.title,
        authorId: topic.authorId,
        deletedByRole: role,
        reason: reason?.trim() || "Author deleted discussion",
      },
    },
  });

  return { deleted: topicId };
}

export async function restoreTopic({ topicId, actorId }: { topicId: string; actorId: string }) {
  const topic = await prisma.forumTopic.findUnique({ where: { id: topicId } });
  if (!topic) throw new ApiError("Discussion not found", 404);
  const restored = await prisma.forumTopic.update({
    where: { id: topicId },
    data: { isHidden: false, status: "PUBLISHED" },
  });
  await prisma.auditLog.create({
    data: {
      actorId,
      action: "FORUM_TOPIC_RESTORED",
      resource: "ForumTopic",
      resourceId: topicId,
      details: { title: topic.title },
    },
  });
  return restored;
}

export async function reportTopic({
  topicId,
  userId,
  role,
  reason,
}: {
  topicId: string;
  userId: string;
  role: string;
  reason: string;
}) {
  const topic = await prisma.forumTopic.findUnique({ where: { id: topicId } });
  if (!topic || topic.isHidden) throw new ApiError("Discussion not found", 404);
  if (!reason?.trim()) throw new ApiError("Report reason is required", 400);
  const report = await prisma.forumReport.create({
    data: {
      reporterId: userId,
      reporterType: role || "STUDENT",
      targetType: "TOPIC",
      targetId: topicId,
      reason: reason.trim(),
    },
  });
  await prisma.auditLog.create({
    data: {
      actorId: userId,
      action: "FORUM_TOPIC_REPORTED",
      resource: "ForumTopic",
      resourceId: topicId,
      details: { reason: reason.trim() },
    },
  });
  return report;
}

export async function deleteAnswer({
  answerId,
  userId,
  role,
}: {
  answerId: string;
  userId: string;
  role: string;
}) {
  const ans = await prisma.forumAnswer.findUnique({ where: { id: answerId } });
  if (!ans) throw new ApiError("Comment not found", 404);
  const isModerator = role === "FACULTY" || role === "ADMIN" || role === "SUPER_ADMIN";
  if (ans.authorId !== userId && !isModerator) {
    throw new ApiError("You can only delete your own comments", 403);
  }
  await prisma.forumAnswer.delete({ where: { id: answerId } });
  await prisma.forumTopic.update({
    where: { id: ans.topicId },
    data: { answerCount: { decrement: 1 } },
  }).catch(() => {});
  return { deleted: answerId };
}
