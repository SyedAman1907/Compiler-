import { prisma } from "../lib/prisma";
import { ApiError } from "../middleware/error";

export async function getDraft(userId: string, problemId: string) {
  return prisma.codeDraft.findUnique({ where: { userId_problemId: { userId, problemId } } });
}

export async function saveDraft(userId: string, problemId: string, language: string, code: string) {
  return prisma.codeDraft.upsert({
    where: { userId_problemId: { userId, problemId } },
    create: { userId, problemId, language: language as any, code },
    update: { code, language: language as any },
  });
}

export async function deleteDraft(userId: string, problemId: string) {
  return prisma.codeDraft.delete({ where: { userId_problemId: { userId, problemId } } });
}
