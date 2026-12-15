-- Forum enums
CREATE TYPE "public"."ForumTopicType" AS ENUM ('ASK_DOUBT', 'SHARE_SOLUTION', 'EXPLAIN_CONCEPT', 'DISCUSS_ALGORITHM', 'DISCUSS_ERROR', 'SHARE_TIP', 'GENERAL');
CREATE TYPE "public"."ForumTopicStatus" AS ENUM ('PUBLISHED', 'DRAFT', 'ARCHIVED', 'LOCKED', 'HIDDEN');
CREATE TYPE "public"."ForumVoteType" AS ENUM ('UPVOTE');
CREATE TYPE "public"."ForumReportStatus" AS ENUM ('PENDING', 'REVIEWED', 'RESOLVED', 'DISMISSED');
CREATE TYPE "public"."ForumNotificationType" AS ENUM ('TOPIC_ANSWER', 'COMMENT_REPLY', 'MENTION', 'ANSWER_ACCEPTED', 'ANSWER_VERIFIED', 'VERIFICATION_REVOKED', 'TOPIC_PINNED', 'MODERATION_ACTION');

-- ForumCategory
CREATE TABLE "public"."ForumCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "color" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ForumCategory_pkey" PRIMARY KEY ("id")
);

-- ForumTopic
CREATE TABLE "public"."ForumTopic" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "excerpt" TEXT,
    "type" "ForumTopicType" NOT NULL DEFAULT 'GENERAL',
    "status" "ForumTopicStatus" NOT NULL DEFAULT 'PUBLISHED',
    "authorId" TEXT NOT NULL,
    "authorType" TEXT NOT NULL,
    "authorRegistrationNumber" TEXT,
    "authorName" TEXT,
    "problemId" TEXT,
    "programmingLanguage" TEXT,
    "timeComplexity" TEXT,
    "spaceComplexity" TEXT,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "isHidden" BOOLEAN NOT NULL DEFAULT false,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "upvoteCount" INTEGER NOT NULL DEFAULT 0,
    "answerCount" INTEGER NOT NULL DEFAULT 0,
    "acceptedAnswerId" TEXT,
    "categoryId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ForumTopic_pkey" PRIMARY KEY ("id")
);

-- ForumTag
CREATE TABLE "public"."ForumTag" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ForumTag_pkey" PRIMARY KEY ("id")
);

-- _ForumTopicToForumTag
CREATE TABLE "public"."_ForumTopicToForumTag" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- ForumAttachment
CREATE TABLE "public"."ForumAttachment" (
    "id" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "fileUrl" TEXT NOT NULL,
    "fileType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ForumAttachment_pkey" PRIMARY KEY ("id")
);

-- ForumAnswer
CREATE TABLE "public"."ForumAnswer" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorType" TEXT NOT NULL,
    "authorRegistrationNumber" TEXT,
    "authorName" TEXT,
    "isAccepted" BOOLEAN NOT NULL DEFAULT false,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "verifiedBy" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "verifiedByName" TEXT,
    "upvoteCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ForumAnswer_pkey" PRIMARY KEY ("id")
);

-- ForumComment
CREATE TABLE "public"."ForumComment" (
    "id" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "topicId" TEXT,
    "answerId" TEXT,
    "parentId" TEXT,
    "authorId" TEXT NOT NULL,
    "authorType" TEXT NOT NULL,
    "authorRegistrationNumber" TEXT,
    "authorName" TEXT,
    "upvoteCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ForumComment_pkey" PRIMARY KEY ("id")
);

-- ForumVote
CREATE TABLE "public"."ForumVote" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "type" "ForumVoteType" NOT NULL DEFAULT 'UPVOTE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ForumVote_pkey" PRIMARY KEY ("id")
);

-- ForumBookmark
CREATE TABLE "public"."ForumBookmark" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "topicId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ForumBookmark_pkey" PRIMARY KEY ("id")
);

-- ForumReport
CREATE TABLE "public"."ForumReport" (
    "id" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "reporterType" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "description" TEXT,
    "status" "ForumReportStatus" NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "decision" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ForumReport_pkey" PRIMARY KEY ("id")
);

-- CommunityPointsLedger
CREATE TABLE "public"."CommunityPointsLedger" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "userType" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "points" INTEGER NOT NULL,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CommunityPointsLedger_pkey" PRIMARY KEY ("id")
);

-- ForumNotification
CREATE TABLE "public"."ForumNotification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" "ForumNotificationType" NOT NULL DEFAULT 'TOPIC_ANSWER',
    "title" TEXT NOT NULL,
    "content" TEXT,
    "link" TEXT,
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ForumNotification_pkey" PRIMARY KEY ("id")
);

-- CredentialImport
CREATE TABLE "public"."CredentialImport" (
    "id" TEXT NOT NULL,
    "fileName" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "totalRows" INTEGER NOT NULL DEFAULT 0,
    "validRows" INTEGER NOT NULL DEFAULT 0,
    "invalidRows" INTEGER NOT NULL DEFAULT 0,
    "duplicateRows" INTEGER NOT NULL DEFAULT 0,
    "matchedRows" INTEGER NOT NULL DEFAULT 0,
    "unmatchedRows" INTEGER NOT NULL DEFAULT 0,
    "importedRows" INTEGER NOT NULL DEFAULT 0,
    "importLog" JSON,
    "importedBy" TEXT,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CredentialImport_pkey" PRIMARY KEY ("id")
);

-- CredentialImportError
CREATE TABLE "public"."CredentialImportError" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "rowNumber" INTEGER NOT NULL,
    "registrationNumber" TEXT,
    "dob" TEXT,
    "error" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CredentialImportError_pkey" PRIMARY KEY ("id")
);

-- Unique indexes
CREATE UNIQUE INDEX "ForumCategory_name_key" ON "public"."ForumCategory"("name");
CREATE UNIQUE INDEX "ForumCategory_slug_key" ON "public"."ForumCategory"("slug");
CREATE UNIQUE INDEX "ForumTopic_slug_key" ON "public"."ForumTopic"("slug");
CREATE UNIQUE INDEX "ForumTag_name_key" ON "public"."ForumTag"("name");
CREATE UNIQUE INDEX "ForumTag_slug_key" ON "public"."ForumTag"("slug");
CREATE UNIQUE INDEX "_ForumTopicToForumTag_AB_unique" ON "public"."_ForumTopicToForumTag"("A", "B");
CREATE UNIQUE INDEX "ForumVote_userId_targetType_targetId_key" ON "public"."ForumVote"("userId", "targetType", "targetId");
CREATE UNIQUE INDEX "ForumBookmark_userId_topicId_key" ON "public"."ForumBookmark"("userId", "topicId");

-- Indexes
CREATE INDEX "ForumCategory_isActive_idx" ON "public"."ForumCategory"("isActive");
CREATE INDEX "ForumCategory_sortOrder_idx" ON "public"."ForumCategory"("sortOrder");
CREATE INDEX "ForumTopic_status_idx" ON "public"."ForumTopic"("status");
CREATE INDEX "ForumTopic_categoryId_idx" ON "public"."ForumTopic"("categoryId");
CREATE INDEX "ForumTopic_authorId_idx" ON "public"."ForumTopic"("authorId");
CREATE INDEX "ForumTopic_isPinned_idx" ON "public"."ForumTopic"("isPinned");
CREATE INDEX "ForumTopic_lastActivityAt_idx" ON "public"."ForumTopic"("lastActivityAt");
CREATE INDEX "ForumTopic_slug_idx" ON "public"."ForumTopic"("slug");
CREATE INDEX "ForumTag_slug_idx" ON "public"."ForumTag"("slug");
CREATE INDEX "_ForumTopicToForumTag_B_index" ON "public"."_ForumTopicToForumTag"("B");
CREATE INDEX "ForumAttachment_topicId_idx" ON "public"."ForumAttachment"("topicId");
CREATE INDEX "ForumAnswer_topicId_idx" ON "public"."ForumAnswer"("topicId");
CREATE INDEX "ForumAnswer_authorId_idx" ON "public"."ForumAnswer"("authorId");
CREATE INDEX "ForumAnswer_isAccepted_idx" ON "public"."ForumAnswer"("isAccepted");
CREATE INDEX "ForumAnswer_isVerified_idx" ON "public"."ForumAnswer"("isVerified");
CREATE INDEX "ForumComment_topicId_idx" ON "public"."ForumComment"("topicId");
CREATE INDEX "ForumComment_answerId_idx" ON "public"."ForumComment"("answerId");
CREATE INDEX "ForumComment_parentId_idx" ON "public"."ForumComment"("parentId");
CREATE INDEX "ForumComment_authorId_idx" ON "public"."ForumComment"("authorId");
CREATE INDEX "ForumVote_targetType_targetId_idx" ON "public"."ForumVote"("targetType", "targetId");
CREATE INDEX "ForumBookmark_userId_idx" ON "public"."ForumBookmark"("userId");
CREATE INDEX "ForumReport_status_idx" ON "public"."ForumReport"("status");
CREATE INDEX "ForumReport_targetType_targetId_idx" ON "public"."ForumReport"("targetType", "targetId");
CREATE INDEX "CommunityPointsLedger_userId_idx" ON "public"."CommunityPointsLedger"("userId");
CREATE INDEX "ForumNotification_userId_idx" ON "public"."ForumNotification"("userId");
CREATE INDEX "ForumNotification_isRead_idx" ON "public"."ForumNotification"("isRead");
CREATE INDEX "CredentialImport_status_idx" ON "public"."CredentialImport"("status");
CREATE INDEX "CredentialImport_importedBy_idx" ON "public"."CredentialImport"("importedBy");
CREATE INDEX "CredentialImportError_importId_idx" ON "public"."CredentialImportError"("importId");

-- Foreign keys
ALTER TABLE "public"."ForumTopic" ADD CONSTRAINT "ForumTopic_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "public"."ForumCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."_ForumTopicToForumTag" ADD CONSTRAINT "_ForumTopicToForumTag_A_fkey" FOREIGN KEY ("A") REFERENCES "public"."ForumTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."_ForumTopicToForumTag" ADD CONSTRAINT "_ForumTopicToForumTag_B_fkey" FOREIGN KEY ("B") REFERENCES "public"."ForumTag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ForumAttachment" ADD CONSTRAINT "ForumAttachment_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "public"."ForumTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ForumAnswer" ADD CONSTRAINT "ForumAnswer_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "public"."ForumTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ForumComment" ADD CONSTRAINT "ForumComment_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "public"."ForumTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ForumComment" ADD CONSTRAINT "ForumComment_answerId_fkey" FOREIGN KEY ("answerId") REFERENCES "public"."ForumAnswer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ForumComment" ADD CONSTRAINT "ForumComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "public"."ForumComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ForumBookmark" ADD CONSTRAINT "ForumBookmark_topicId_fkey" FOREIGN KEY ("topicId") REFERENCES "public"."ForumTopic"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."CredentialImportError" ADD CONSTRAINT "CredentialImportError_importId_fkey" FOREIGN KEY ("importId") REFERENCES "public"."CredentialImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;
