import { Request, Response, NextFunction } from "express";
import { z } from "zod";
import {
  listCategories,
  listTopics,
  getTopicDetail,
  createTopic,
  upvoteTarget,
  bookmarkTopic,
  createAnswer,
  acceptAnswer,
  verifyAnswer,
  listMyTopics,
  listMyBookmarks,
  getCommunityLeaderboard,
  updateTopic,
  softDeleteTopic,
  restoreTopic,
  reportTopic,
  deleteAnswer,
  type TopicSummary,
} from "../services/forum.service";
import { authenticate, requireAuth, authorize } from "../middleware/auth";
import { ApiError } from "../middleware/error";

const topicSchema = z.object({
  title: z.string().min(3, "Title must be at least 3 characters").max(200),
  content: z.string().min(10, "Content must be at least 10 characters"),
  type: z.enum(["ASK_DOUBT", "SHARE_SOLUTION", "EXPLAIN_CONCEPT", "DISCUSS_ALGORITHM", "DISCUSS_ERROR", "SHARE_TIP", "GENERAL"]).default("GENERAL"),
  categoryId: z.string().optional(),
  problemId: z.string().optional(),
  programmingLanguage: z.string().optional(),
  timeComplexity: z.string().optional(),
  spaceComplexity: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

const answerSchema = z.object({
  content: z.string().min(5, "Answer must be at least 5 characters"),
});

export async function getCategories(req: Request, res: Response, next: NextFunction) {
  try {
    const categories = await listCategories();
    res.json({ success: true, data: categories });
  } catch (err) {
    next(err);
  }
}

export async function getTopics(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const result = await listTopics({
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 20,
      category: req.query.category as string,
      search: req.query.search as string,
      sort: req.query.sort as string,
      userId: authReq.user?.id,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getTopic(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const result = await getTopicDetail(req.params.topicId, authReq.user?.id);
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function postTopic(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = topicSchema.parse(req.body);
    const topic = await createTopic({
      authorId: authReq.user.id,
      authorType: authReq.user.role,
      authorRegistrationNumber: authReq.user.registrationNumber || null,
      authorName: authReq.user.fullName,
      title: data.title,
      content: data.content,
      type: data.type,
      categoryId: data.categoryId,
      problemId: data.problemId,
      programmingLanguage: data.programmingLanguage,
      timeComplexity: data.timeComplexity,
      spaceComplexity: data.spaceComplexity,
      tags: data.tags || [],
    });
    res.status(201).json({ success: true, data: topic });
  } catch (err) {
    next(err);
  }
}

export async function postAnswer(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = answerSchema.parse(req.body);
    const answer = await createAnswer({
      topicId: req.params.topicId,
      authorId: authReq.user.id,
      authorType: authReq.user.role,
      authorRegistrationNumber: authReq.user.registrationNumber || null,
      authorName: authReq.user.fullName,
      content: data.content,
    });
    res.status(201).json({ success: true, data: answer });
  } catch (err) {
    next(err);
  }
}

export async function postUpvote(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const targetType = (req.params.targetType || req.body.targetType) as "TOPIC" | "ANSWER" | "COMMENT";
    const targetId = req.params.targetId || req.body.targetId;
    const result = await upvoteTarget({ userId: authReq.user.id, targetType, targetId });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function postBookmark(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const result = await bookmarkTopic({
      userId: authReq.user.id,
      topicId: req.params.topicId,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function postAcceptAnswer(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const result = await acceptAnswer({ answerId: req.params.answerId, userId: authReq.user.id });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function postVerifyAnswer(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const result = await verifyAnswer({
      answerId: req.params.answerId,
      facultyId: authReq.user.id,
      facultyName: authReq.user.fullName,
    });
    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
}

export async function getMyTopics(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const topics = await listMyTopics({ userId: authReq.user.id });
    res.json({ success: true, data: topics });
  } catch (err) {
    next(err);
  }
}

export async function getMyBookmarks(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const topics = await listMyBookmarks({ userId: authReq.user.id });
    res.json({ success: true, data: topics });
  } catch (err) {
    next(err);
  }
}

export async function getLeaderboard(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = await getCommunityLeaderboard({
      userId: authReq.user.id,
      role: authReq.user.role,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function patchTopicHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = await updateTopic({
      topicId: req.params.topicId,
      userId: authReq.user.id,
      role: authReq.user.role,
      title: req.body?.title,
      content: req.body?.content,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteTopicHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = await softDeleteTopic({
      topicId: req.params.topicId,
      userId: authReq.user.id,
      role: authReq.user.role,
      reason: req.body?.reason || (req.query.reason as string),
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function restoreTopicHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = await restoreTopic({ topicId: req.params.topicId, actorId: authReq.user.id });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function reportTopicHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = await reportTopic({
      topicId: req.params.topicId,
      userId: authReq.user.id,
      role: authReq.user.role,
      reason: req.body?.reason,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export async function deleteAnswerHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const authReq = req as any;
    const data = await deleteAnswer({
      answerId: req.params.answerId,
      userId: authReq.user.id,
      role: authReq.user.role,
    });
    res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

export const forumRoutes = [
  { method: "get", path: "/categories", handler: [authenticate, requireAuth, getCategories] },
  { method: "get", path: "/topics", handler: [authenticate, requireAuth, getTopics] },
  { method: "get", path: "/topics/:topicId", handler: [authenticate, requireAuth, getTopic] },
  { method: "post", path: "/topics", handler: [authenticate, requireAuth, postTopic] },
  { method: "patch", path: "/topics/:topicId", handler: [authenticate, requireAuth, patchTopicHandler] },
  { method: "delete", path: "/topics/:topicId", handler: [authenticate, requireAuth, deleteTopicHandler] },
  { method: "post", path: "/topics/:topicId/restore", handler: [authenticate, requireAuth, authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), restoreTopicHandler] },
  { method: "post", path: "/topics/:topicId/report", handler: [authenticate, requireAuth, reportTopicHandler] },
  { method: "delete", path: "/answers/:answerId", handler: [authenticate, requireAuth, deleteAnswerHandler] },
  { method: "post", path: "/topics/:topicId/answers", handler: [authenticate, requireAuth, postAnswer] },
  { method: "post", path: "/topics/:topicId/upvote", handler: [authenticate, requireAuth, (req: any, res: any, next: any) => { req.params.targetType = "TOPIC"; req.params.targetId = req.params.topicId; next(); }, postUpvote] },
  { method: "post", path: "/answers/:answerId/upvote", handler: [authenticate, requireAuth, (req: any, res: any, next: any) => { req.params.targetType = "ANSWER"; req.params.targetId = req.params.answerId; next(); }, postUpvote] },
  { method: "post", path: "/topics/:topicId/bookmark", handler: [authenticate, requireAuth, postBookmark] },
  { method: "post", path: "/answers/:answerId/accept", handler: [authenticate, requireAuth, postAcceptAnswer] },
  { method: "post", path: "/answers/:answerId/verify", handler: [authenticate, requireAuth, authorize("FACULTY", "ADMIN", "SUPER_ADMIN"), postVerifyAnswer] },
  { method: "get", path: "/my-topics", handler: [authenticate, requireAuth, getMyTopics] },
  { method: "get", path: "/bookmarks", handler: [authenticate, requireAuth, getMyBookmarks] },
  { method: "get", path: "/leaderboard", handler: [authenticate, requireAuth, getLeaderboard] },
];
