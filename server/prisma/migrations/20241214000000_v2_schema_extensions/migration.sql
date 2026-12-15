-- CreateEnum
CREATE TYPE "public"."BattleStatus" AS ENUM ('WAITING', 'MATCHING', 'ACCEPTED', 'STARTED', 'COMPLETED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "public"."BattleType" AS ENUM ('DUEL_1V1', 'MULTIPLAYER', 'TEAM', 'DEBUGGING', 'OPTIMIZATION', 'BLIND', 'REVERSE', 'GOLF', 'SQL', 'SYSTEM_DESIGN');

-- CreateEnum
CREATE TYPE "public"."MatchmakingStatus" AS ENUM ('QUEUED', 'MATCHED', 'CANCELLED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "public"."RatingDivision" AS ENUM ('BEGINNER', 'INTERMEDIATE', 'ADVANCED', 'EXPERT', 'MASTER', 'GRANDMASTER');

-- CreateEnum
CREATE TYPE "public"."TeamRole" AS ENUM ('LEADER', 'MEMBER');

-- CreateEnum
CREATE TYPE "public"."SkillCategory" AS ENUM ('DSA', 'ALGORITHMS', 'DATABASE', 'OPERATING_SYSTEMS', 'COMPUTER_NETWORKS', 'OOP', 'SYSTEM_DESIGN', 'APTITUDE');

-- CreateEnum
CREATE TYPE "public"."RoadmapStatus" AS ENUM ('ACTIVE', 'COMPLETED', 'PAUSED');

-- CreateEnum
CREATE TYPE "public"."InterviewType" AS ENUM ('TECHNICAL', 'BEHAVIORAL', 'SYSTEM_DESIGN', 'CODING', 'ML_CASE');

-- CreateEnum
CREATE TYPE "public"."InterviewStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "public"."DiscussionType" AS ENUM ('QUESTION', 'ANNOUNCEMENT', 'RESOURCE', 'GENERAL', 'CODE_REVIEW');

-- CreateEnum
CREATE TYPE "public"."DiscussionStatus" AS ENUM ('OPEN', 'CLOSED', 'PINNED', 'LOCKED');

-- CreateEnum
CREATE TYPE "public"."RoomType" AS ENUM ('CODING', 'DEBUGGING', 'SYSTEM_DESIGN');

-- CreateEnum
CREATE TYPE "public"."RoomStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "public"."ReviewStatus" AS ENUM ('PENDING', 'REVIEWING', 'CLEARED', 'FLAGGED', 'DISQUALIFIED', 'APPEALED');

-- CreateEnum
CREATE TYPE "public"."HealthEventSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

-- CreateEnum
CREATE TYPE "public"."PlacementResourceType" AS ENUM ('ROADMAP', 'QUESTION', 'MCQ', 'CHALLENGE', 'INTERVIEW_EXPERIENCE');

-- CreateEnum
CREATE TYPE "public"."PlacementDifficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- CreateTable
CREATE TABLE "public"."CodingBattle" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "type" "BattleType" NOT NULL DEFAULT 'DUEL_1V1',
    "status" "BattleStatus" NOT NULL DEFAULT 'WAITING',
    "creatorId" TEXT NOT NULL,
    "opponentId" TEXT,
    "winnerId" TEXT,
    "problemId" TEXT,
    "teamId" TEXT,
    "timeLimitMinutes" INTEGER NOT NULL DEFAULT 30,
    "maxParticipants" INTEGER NOT NULL DEFAULT 2,
    "isPrivate" BOOLEAN NOT NULL DEFAULT false,
    "invitationCode" TEXT,
    "eloChange" INTEGER,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CodingBattle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."BattleParticipant" (
    "id" TEXT NOT NULL,
    "battleId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "score" INTEGER NOT NULL DEFAULT 0,
    "problemsSolved" INTEGER NOT NULL DEFAULT 0,
    "totalPenalty" INTEGER NOT NULL DEFAULT 0,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isWinner" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "BattleParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."MatchmakingQueue" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "battleType" "BattleType" NOT NULL DEFAULT 'DUEL_1V1',
    "status" "MatchmakingStatus" NOT NULL DEFAULT 'QUEUED',
    "minElo" INTEGER,
    "maxElo" INTEGER,
    "currentElo" INTEGER,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "matchedAt" TIMESTAMP(3),
    "battleId" TEXT,

    CONSTRAINT "MatchmakingQueue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Team" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "description" TEXT,
    "captainId" TEXT NOT NULL,
    "maxMembers" INTEGER NOT NULL DEFAULT 5,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."TeamMember" (
    "id" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "TeamRole" NOT NULL DEFAULT 'MEMBER',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."RatingHistory" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "battleId" TEXT,
    "contestId" TEXT,
    "oldRating" INTEGER NOT NULL,
    "newRating" INTEGER NOT NULL,
    "ratingChange" INTEGER NOT NULL,
    "division" "RatingDivision" NOT NULL,
    "divisionChanged" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RatingHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."UserRating" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "currentRating" INTEGER NOT NULL DEFAULT 1200,
    "gamesPlayed" INTEGER NOT NULL DEFAULT 0,
    "gamesWon" INTEGER NOT NULL DEFAULT 0,
    "gamesLost" INTEGER NOT NULL DEFAULT 0,
    "gamesDrawn" INTEGER NOT NULL DEFAULT 0,
    "currentDivision" "RatingDivision" NOT NULL DEFAULT 'BEGINNER',
    "maxRating" INTEGER NOT NULL DEFAULT 1200,
    "maxDivision" "RatingDivision" NOT NULL DEFAULT 'BEGINNER',
    "lastRatingUpdate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserRating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."SkillAssessment" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "category" "SkillCategory" NOT NULL,
    "score" INTEGER NOT NULL,
    "level" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" JSON,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SkillAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."LearningRoadmap" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "targetRole" TEXT,
    "targetCompany" TEXT,
    "status" "RoadmapStatus" NOT NULL DEFAULT 'ACTIVE',
    "progress" INTEGER NOT NULL DEFAULT 0,
    "weeks" INTEGER NOT NULL DEFAULT 12,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningRoadmap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."RoadmapMilestone" (
    "id" TEXT NOT NULL,
    "roadmapId" TEXT NOT NULL,
    "weekNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "topics" TEXT[],
    "isCompleted" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "RoadmapMilestone_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."MockInterview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "interviewerId" TEXT,
    "type" "InterviewType" NOT NULL,
    "status" "InterviewStatus" NOT NULL DEFAULT 'SCHEDULED',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "scheduledAt" TIMESTAMP(3),
    "durationMinutes" INTEGER NOT NULL DEFAULT 30,
    "score" INTEGER,
    "feedback" TEXT,
    "strengths" TEXT[],
    "weaknesses" TEXT[],
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MockInterview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."InterviewQuestion" (
    "id" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "aiFeedback" TEXT,
    "score" INTEGER,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."InterviewFeedback" (
    "id" TEXT NOT NULL,
    "interviewId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InterviewFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Discussion" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "type" "DiscussionType" NOT NULL DEFAULT 'GENERAL',
    "status" "DiscussionStatus" NOT NULL DEFAULT 'OPEN',
    "authorId" TEXT NOT NULL,
    "contestId" TEXT,
    "problemId" TEXT,
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Discussion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."DiscussionComment" (
    "id" TEXT NOT NULL,
    "discussionId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "parentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DiscussionComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."DiscussionVote" (
    "id" TEXT NOT NULL,
    "discussionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "value" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DiscussionVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."CodeReview" (
    "id" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "code" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "aiFeedback" TEXT,
    "humanFeedback" TEXT,
    "score" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CodeReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Mentorship" (
    "id" TEXT NOT NULL,
    "mentorId" TEXT NOT NULL,
    "menteeId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "goals" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Mentorship_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."CollaborativeRoom" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "type" "RoomType" NOT NULL DEFAULT 'CODING',
    "status" "RoomStatus" NOT NULL DEFAULT 'ACTIVE',
    "ownerId" TEXT NOT NULL,
    "password" TEXT,
    "maxUsers" INTEGER NOT NULL DEFAULT 10,
    "yjsDocumentId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CollaborativeRoom_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."CollaborativeRoomUser" (
    "id" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "cursorPosition" JSON,
    "selectionRange" JSON,

    CONSTRAINT "CollaborativeRoomUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."CodeSnapshot" (
    "id" TEXT NOT NULL,
    "roomId" TEXT,
    "userId" TEXT NOT NULL,
    "problemId" TEXT,
    "code" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CodeSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ContestTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "createdBy" TEXT NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "config" JSON NOT NULL,
    "problemIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContestTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ContestWaitlist" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "admitted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ContestWaitlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ContestClarification" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "isPublic" BOOLEAN NOT NULL DEFAULT false,
    "answeredBy" TEXT,
    "answeredAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContestClarification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."ContestDispute" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolution" TEXT,
    "resolvedBy" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContestDispute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."RejudgeJob" (
    "id" TEXT NOT NULL,
    "submissionId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "RejudgeJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."IntegrityReview" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reviewerId" TEXT,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "riskScore" INTEGER NOT NULL DEFAULT 0,
    "details" JSON,
    "decision" TEXT,
    "appealDeadline" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrityReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."IntegrityAppeal" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrityAppeal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."FeatureFlag" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "rolloutPercentage" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeatureFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."SystemHealthEvent" (
    "id" TEXT NOT NULL,
    "service" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "severity" "HealthEventSeverity" NOT NULL DEFAULT 'INFO',
    "message" TEXT NOT NULL,
    "details" JSON,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SystemHealthEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PlacementRoadmap" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "targetRole" TEXT NOT NULL,
    "targetCompany" TEXT,
    "weeks" INTEGER NOT NULL,
    "isPublic" BOOLEAN NOT NULL DEFAULT true,
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlacementRoadmap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PlacementRoadmapItem" (
    "id" TEXT NOT NULL,
    "roadmapId" TEXT NOT NULL,
    "weekNumber" INTEGER NOT NULL,
    "dayNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "type" "PlacementResourceType" NOT NULL,
    "contentId" TEXT,
    "isRequired" BOOLEAN NOT NULL DEFAULT true,
    "orderIndex" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PlacementRoadmapItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."PlacementQuestion" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "company" TEXT,
    "role" TEXT,
    "type" "PlacementResourceType" NOT NULL,
    "difficulty" "PlacementDifficulty" NOT NULL DEFAULT 'MEDIUM',
    "tags" TEXT[],
    "inputFormat" TEXT,
    "outputFormat" TEXT,
    "constraints" TEXT,
    "testCases" JSON,
    "starterCode" JSON,
    "timeLimitMinutes" INTEGER NOT NULL DEFAULT 30,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlacementQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."NotificationPreference" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emailEnabled" BOOLEAN NOT NULL DEFAULT true,
    "pushEnabled" BOOLEAN NOT NULL DEFAULT true,
    "contestReminders" BOOLEAN NOT NULL DEFAULT true,
    "battleInvites" BOOLEAN NOT NULL DEFAULT true,
    "achievementAlerts" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey - CodingBattle
ALTER TABLE "public"."CodingBattle" ADD CONSTRAINT "CodingBattle_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."CodingBattle" ADD CONSTRAINT "CodingBattle_opponentId_fkey" FOREIGN KEY ("opponentId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."CodingBattle" ADD CONSTRAINT "CodingBattle_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."CodingBattle" ADD CONSTRAINT "CodingBattle_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "public"."Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."CodingBattle" ADD CONSTRAINT "CodingBattle_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "public"."Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - BattleParticipant
ALTER TABLE "public"."BattleParticipant" ADD CONSTRAINT "BattleParticipant_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "public"."CodingBattle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."BattleParticipant" ADD CONSTRAINT "BattleParticipant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - MatchmakingQueue
ALTER TABLE "public"."MatchmakingQueue" ADD CONSTRAINT "MatchmakingQueue_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."MatchmakingQueue" ADD CONSTRAINT "MatchmakingQueue_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "public"."CodingBattle"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - Team
ALTER TABLE "public"."Team" ADD CONSTRAINT "Team_captainId_fkey" FOREIGN KEY ("captainId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - TeamMember
ALTER TABLE "public"."TeamMember" ADD CONSTRAINT "TeamMember_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "public"."Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."TeamMember" ADD CONSTRAINT "TeamMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - RatingHistory
ALTER TABLE "public"."RatingHistory" ADD CONSTRAINT "RatingHistory_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."RatingHistory" ADD CONSTRAINT "RatingHistory_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "public"."CodingBattle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."RatingHistory" ADD CONSTRAINT "RatingHistory_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "public"."Contest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - UserRating
ALTER TABLE "public"."UserRating" ADD CONSTRAINT "UserRating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - SkillAssessment
ALTER TABLE "public"."SkillAssessment" ADD CONSTRAINT "SkillAssessment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - LearningRoadmap
ALTER TABLE "public"."LearningRoadmap" ADD CONSTRAINT "LearningRoadmap_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - RoadmapMilestone
ALTER TABLE "public"."RoadmapMilestone" ADD CONSTRAINT "RoadmapMilestone_roadmapId_fkey" FOREIGN KEY ("roadmapId") REFERENCES "public"."LearningRoadmap"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - MockInterview
ALTER TABLE "public"."MockInterview" ADD CONSTRAINT "MockInterview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."MockInterview" ADD CONSTRAINT "MockInterview_interviewerId_fkey" FOREIGN KEY ("interviewerId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - InterviewQuestion
ALTER TABLE "public"."InterviewQuestion" ADD CONSTRAINT "InterviewQuestion_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "public"."MockInterview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - InterviewFeedback
ALTER TABLE "public"."InterviewFeedback" ADD CONSTRAINT "InterviewFeedback_interviewId_fkey" FOREIGN KEY ("interviewId") REFERENCES "public"."MockInterview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - Discussion
ALTER TABLE "public"."Discussion" ADD CONSTRAINT "Discussion_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."Discussion" ADD CONSTRAINT "Discussion_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "public"."Contest"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."Discussion" ADD CONSTRAINT "Discussion_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "public"."Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - DiscussionComment
ALTER TABLE "public"."DiscussionComment" ADD CONSTRAINT "DiscussionComment_discussionId_fkey" FOREIGN KEY ("discussionId") REFERENCES "public"."Discussion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."DiscussionComment" ADD CONSTRAINT "DiscussionComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."DiscussionComment" ADD CONSTRAINT "DiscussionComment_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "public"."DiscussionComment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - DiscussionVote
ALTER TABLE "public"."DiscussionVote" ADD CONSTRAINT "DiscussionVote_discussionId_fkey" FOREIGN KEY ("discussionId") REFERENCES "public"."Discussion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."DiscussionVote" ADD CONSTRAINT "DiscussionVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - CodeReview
ALTER TABLE "public"."CodeReview" ADD CONSTRAINT "CodeReview_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."CodeReview" ADD CONSTRAINT "CodeReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - Mentorship
ALTER TABLE "public"."Mentorship" ADD CONSTRAINT "Mentorship_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."Mentorship" ADD CONSTRAINT "Mentorship_menteeId_fkey" FOREIGN KEY ("menteeId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - CollaborativeRoom
ALTER TABLE "public"."CollaborativeRoom" ADD CONSTRAINT "CollaborativeRoom_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - CollaborativeRoomUser
ALTER TABLE "public"."CollaborativeRoomUser" ADD CONSTRAINT "CollaborativeRoomUser_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "public"."CollaborativeRoom"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."CollaborativeRoomUser" ADD CONSTRAINT "CollaborativeRoomUser_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - CodeSnapshot
ALTER TABLE "public"."CodeSnapshot" ADD CONSTRAINT "CodeSnapshot_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "public"."CollaborativeRoom"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "public"."CodeSnapshot" ADD CONSTRAINT "CodeSnapshot_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."CodeSnapshot" ADD CONSTRAINT "CodeSnapshot_problemId_fkey" FOREIGN KEY ("problemId") REFERENCES "public"."Problem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - ContestTemplate
ALTER TABLE "public"."ContestTemplate" ADD CONSTRAINT "ContestTemplate_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - ContestWaitlist
ALTER TABLE "public"."ContestWaitlist" ADD CONSTRAINT "ContestWaitlist_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "public"."Contest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ContestWaitlist" ADD CONSTRAINT "ContestWaitlist_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - ContestClarification
ALTER TABLE "public"."ContestClarification" ADD CONSTRAINT "ContestClarification_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "public"."Contest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ContestClarification" ADD CONSTRAINT "ContestClarification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ContestClarification" ADD CONSTRAINT "ContestClarification_answeredBy_fkey" FOREIGN KEY ("answeredBy") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - ContestDispute
ALTER TABLE "public"."ContestDispute" ADD CONSTRAINT "ContestDispute_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "public"."Contest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ContestDispute" ADD CONSTRAINT "ContestDispute_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "public"."Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ContestDispute" ADD CONSTRAINT "ContestDispute_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."ContestDispute" ADD CONSTRAINT "ContestDispute_resolvedBy_fkey" FOREIGN KEY ("resolvedBy") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - RejudgeJob
ALTER TABLE "public"."RejudgeJob" ADD CONSTRAINT "RejudgeJob_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "public"."Submission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."RejudgeJob" ADD CONSTRAINT "RejudgeJob_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - IntegrityReview
ALTER TABLE "public"."IntegrityReview" ADD CONSTRAINT "IntegrityReview_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "public"."IntegrityEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."IntegrityReview" ADD CONSTRAINT "IntegrityReview_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "public"."Contest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."IntegrityReview" ADD CONSTRAINT "IntegrityReview_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."IntegrityReview" ADD CONSTRAINT "IntegrityReview_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - IntegrityAppeal
ALTER TABLE "public"."IntegrityAppeal" ADD CONSTRAINT "IntegrityAppeal_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "public"."IntegrityReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."IntegrityAppeal" ADD CONSTRAINT "IntegrityAppeal_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "public"."IntegrityAppeal" ADD CONSTRAINT "IntegrityAppeal_reviewedBy_fkey" FOREIGN KEY ("reviewedBy") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - PlacementRoadmap
ALTER TABLE "public"."PlacementRoadmap" ADD CONSTRAINT "PlacementRoadmap_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey - PlacementRoadmapItem
ALTER TABLE "public"."PlacementRoadmapItem" ADD CONSTRAINT "PlacementRoadmapItem_roadmapId_fkey" FOREIGN KEY ("roadmapId") REFERENCES "public"."PlacementRoadmap"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey - NotificationPreference
ALTER TABLE "public"."NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Create unique constraints
CREATE UNIQUE INDEX "CodingBattle_slug_key" ON "public"."CodingBattle"("slug");
CREATE UNIQUE INDEX "CodingBattle_invitationCode_key" ON "public"."CodingBattle"("invitationCode");
CREATE UNIQUE INDEX "BattleParticipant_battleId_userId_key" ON "public"."BattleParticipant"("battleId", "userId");
CREATE UNIQUE INDEX "MatchmakingQueue_battleId_key" ON "public"."MatchmakingQueue"("battleId");
CREATE UNIQUE INDEX "Team_name_key" ON "public"."Team"("name");
CREATE UNIQUE INDEX "Team_slug_key" ON "public"."Team"("slug");
CREATE UNIQUE INDEX "TeamMember_teamId_userId_key" ON "public"."TeamMember"("teamId", "userId");
CREATE UNIQUE INDEX "UserRating_userId_key" ON "public"."UserRating"("userId");
CREATE UNIQUE INDEX "SkillAssessment_userId_category_key" ON "public"."SkillAssessment"("userId", "category");
CREATE UNIQUE INDEX "RoadmapMilestone_roadmapId_weekNumber_key" ON "public"."RoadmapMilestone"("roadmapId", "weekNumber");
CREATE UNIQUE INDEX "DiscussionVote_discussionId_userId_key" ON "public"."DiscussionVote"("discussionId", "userId");
CREATE UNIQUE INDEX "CollaborativeRoom_slug_key" ON "public"."CollaborativeRoom"("slug");
CREATE UNIQUE INDEX "CollaborativeRoomUser_roomId_userId_key" ON "public"."CollaborativeRoomUser"("roomId", "userId");
CREATE UNIQUE INDEX "IntegrityReview_eventId_key" ON "public"."IntegrityReview"("eventId");
CREATE UNIQUE INDEX "FeatureFlag_key_key" ON "public"."FeatureFlag"("key");
CREATE UNIQUE INDEX "NotificationPreference_userId_key" ON "public"."NotificationPreference"("userId");

-- Create indexes
CREATE INDEX "CodingBattle_status_idx" ON "public"."CodingBattle"("status");
CREATE INDEX "CodingBattle_type_idx" ON "public"."CodingBattle"("type");
CREATE INDEX "CodingBattle_creatorId_idx" ON "public"."CodingBattle"("creatorId");
CREATE INDEX "CodingBattle_winnerId_idx" ON "public"."CodingBattle"("winnerId");
CREATE INDEX "CodingBattle_createdAt_idx" ON "public"."CodingBattle"("createdAt");
CREATE INDEX "BattleParticipant_battleId_idx" ON "public"."BattleParticipant"("battleId");
CREATE INDEX "BattleParticipant_userId_idx" ON "public"."BattleParticipant"("userId");
CREATE INDEX "MatchmakingQueue_status_idx" ON "public"."MatchmakingQueue"("status");
CREATE INDEX "MatchmakingQueue_battleType_idx" ON "public"."MatchmakingQueue"("battleType");
CREATE INDEX "MatchmakingQueue_userId_idx" ON "public"."MatchmakingQueue"("userId");
CREATE INDEX "MatchmakingQueue_joinedAt_idx" ON "public"."MatchmakingQueue"("joinedAt");
CREATE INDEX "Team_slug_idx" ON "public"."Team"("slug");
CREATE INDEX "Team_captainId_idx" ON "public"."Team"("captainId");
CREATE INDEX "Team_isPublic_idx" ON "public"."Team"("isPublic");
CREATE INDEX "RatingHistory_userId_idx" ON "public"."RatingHistory"("userId");
CREATE INDEX "RatingHistory_battleId_idx" ON "public"."RatingHistory"("battleId");
CREATE INDEX "RatingHistory_contestId_idx" ON "public"."RatingHistory"("contestId");
CREATE INDEX "RatingHistory_createdAt_idx" ON "public"."RatingHistory"("createdAt");
CREATE INDEX "RatingHistory_division_idx" ON "public"."RatingHistory"("division");
CREATE INDEX "UserRating_userId_idx" ON "public"."UserRating"("userId");
CREATE INDEX "UserRating_currentRating_idx" ON "public"."UserRating"("currentRating");
CREATE INDEX "UserRating_currentDivision_idx" ON "public"."UserRating"("currentDivision");
CREATE INDEX "SkillAssessment_userId_idx" ON "public"."SkillAssessment"("userId");
CREATE INDEX "SkillAssessment_category_idx" ON "public"."SkillAssessment"("category");
CREATE INDEX "SkillAssessment_assessedAt_idx" ON "public"."SkillAssessment"("assessedAt");
CREATE INDEX "LearningRoadmap_userId_idx" ON "public"."LearningRoadmap"("userId");
CREATE INDEX "LearningRoadmap_status_idx" ON "public"."LearningRoadmap"("status");
CREATE INDEX "RoadmapMilestone_roadmapId_idx" ON "public"."RoadmapMilestone"("roadmapId");
CREATE INDEX "MockInterview_userId_idx" ON "public"."MockInterview"("userId");
CREATE INDEX "MockInterview_status_idx" ON "public"."MockInterview"("status");
CREATE INDEX "MockInterview_type_idx" ON "public"."MockInterview"("type");
CREATE INDEX "MockInterview_scheduledAt_idx" ON "public"."MockInterview"("scheduledAt");
CREATE INDEX "InterviewQuestion_interviewId_idx" ON "public"."InterviewQuestion"("interviewId");
CREATE INDEX "InterviewFeedback_interviewId_idx" ON "public"."InterviewFeedback"("interviewId");
CREATE INDEX "Discussion_authorId_idx" ON "public"."Discussion"("authorId");
CREATE INDEX "Discussion_contestId_idx" ON "public"."Discussion"("contestId");
CREATE INDEX "Discussion_problemId_idx" ON "public"."Discussion"("problemId");
CREATE INDEX "Discussion_type_idx" ON "public"."Discussion"("type");
CREATE INDEX "Discussion_status_idx" ON "public"."Discussion"("status");
CREATE INDEX "Discussion_createdAt_idx" ON "public"."Discussion"("createdAt");
CREATE INDEX "DiscussionComment_discussionId_idx" ON "public"."DiscussionComment"("discussionId");
CREATE INDEX "DiscussionComment_authorId_idx" ON "public"."DiscussionComment"("authorId");
CREATE INDEX "DiscussionComment_parentId_idx" ON "public"."DiscussionComment"("parentId");
CREATE INDEX "DiscussionComment_createdAt_idx" ON "public"."DiscussionComment"("createdAt");
CREATE INDEX "DiscussionVote_discussionId_idx" ON "public"."DiscussionVote"("discussionId");
CREATE INDEX "DiscussionVote_userId_idx" ON "public"."DiscussionVote"("userId");
CREATE INDEX "CodeReview_authorId_idx" ON "public"."CodeReview"("authorId");
CREATE INDEX "CodeReview_reviewerId_idx" ON "public"."CodeReview"("reviewerId");
CREATE INDEX "CodeReview_status_idx" ON "public"."CodeReview"("status");
CREATE INDEX "CodeReview_createdAt_idx" ON "public"."CodeReview"("createdAt");
CREATE INDEX "Mentorship_mentorId_idx" ON "public"."Mentorship"("mentorId");
CREATE INDEX "Mentorship_menteeId_idx" ON "public"."Mentorship"("menteeId");
CREATE INDEX "Mentorship_status_idx" ON "public"."Mentorship"("status");
CREATE INDEX "CollaborativeRoom_slug_idx" ON "public"."CollaborativeRoom"("slug");
CREATE INDEX "CollaborativeRoom_ownerId_idx" ON "public"."CollaborativeRoom"("ownerId");
CREATE INDEX "CollaborativeRoom_status_idx" ON "public"."CollaborativeRoom"("status");
CREATE INDEX "CollaborativeRoom_type_idx" ON "public"."CollaborativeRoom"("type");
CREATE INDEX "CollaborativeRoomUser_roomId_idx" ON "public"."CollaborativeRoomUser"("roomId");
CREATE INDEX "CollaborativeRoomUser_userId_idx" ON "public"."CollaborativeRoomUser"("userId");
CREATE INDEX "CodeSnapshot_roomId_idx" ON "public"."CodeSnapshot"("roomId");
CREATE INDEX "CodeSnapshot_userId_idx" ON "public"."CodeSnapshot"("userId");
CREATE INDEX "CodeSnapshot_problemId_idx" ON "public"."CodeSnapshot"("problemId");
CREATE INDEX "CodeSnapshot_createdAt_idx" ON "public"."CodeSnapshot"("createdAt");
CREATE INDEX "ContestTemplate_createdBy_idx" ON "public"."ContestTemplate"("createdBy");
CREATE INDEX "ContestTemplate_isPublic_idx" ON "public"."ContestTemplate"("isPublic");
CREATE INDEX "ContestWaitlist_contestId_idx" ON "public"."ContestWaitlist"("contestId");
CREATE INDEX "ContestWaitlist_position_idx" ON "public"."ContestWaitlist"("position");
CREATE INDEX "ContestClarification_contestId_idx" ON "public"."ContestClarification"("contestId");
CREATE INDEX "ContestClarification_userId_idx" ON "public"."ContestClarification"("userId");
CREATE INDEX "ContestClarification_isPublic_idx" ON "public"."ContestClarification"("isPublic");
CREATE INDEX "ContestClarification_createdAt_idx" ON "public"."ContestClarification"("createdAt");
CREATE INDEX "ContestDispute_contestId_idx" ON "public"."ContestDispute"("contestId");
CREATE INDEX "ContestDispute_submissionId_idx" ON "public"."ContestDispute"("submissionId");
CREATE INDEX "ContestDispute_userId_idx" ON "public"."ContestDispute"("userId");
CREATE INDEX "ContestDispute_status_idx" ON "public"."ContestDispute"("status");
CREATE INDEX "RejudgeJob_submissionId_idx" ON "public"."RejudgeJob"("submissionId");
CREATE INDEX "RejudgeJob_status_idx" ON "public"."RejudgeJob"("status");
CREATE INDEX "RejudgeJob_createdAt_idx" ON "public"."RejudgeJob"("createdAt");
CREATE INDEX "IntegrityReview_contestId_idx" ON "public"."IntegrityReview"("contestId");
CREATE INDEX "IntegrityReview_userId_idx" ON "public"."IntegrityReview"("userId");
CREATE INDEX "IntegrityReview_status_idx" ON "public"."IntegrityReview"("status");
CREATE INDEX "IntegrityReview_createdAt_idx" ON "public"."IntegrityReview"("createdAt");
CREATE INDEX "IntegrityAppeal_reviewId_idx" ON "public"."IntegrityAppeal"("reviewId");
CREATE INDEX "IntegrityAppeal_userId_idx" ON "public"."IntegrityAppeal"("userId");
CREATE INDEX "IntegrityAppeal_status_idx" ON "public"."IntegrityAppeal"("status");
CREATE INDEX "FeatureFlag_key_idx" ON "public"."FeatureFlag"("key");
CREATE INDEX "FeatureFlag_enabled_idx" ON "public"."FeatureFlag"("enabled");
CREATE INDEX "SystemHealthEvent_service_idx" ON "public"."SystemHealthEvent"("service");
CREATE INDEX "SystemHealthEvent_severity_idx" ON "public"."SystemHealthEvent"("severity");
CREATE INDEX "SystemHealthEvent_createdAt_idx" ON "public"."SystemHealthEvent"("createdAt");
CREATE INDEX "PlacementRoadmap_targetRole_idx" ON "public"."PlacementRoadmap"("targetRole");
CREATE INDEX "PlacementRoadmap_targetCompany_idx" ON "public"."PlacementRoadmap"("targetCompany");
CREATE INDEX "PlacementRoadmap_isPublic_idx" ON "public"."PlacementRoadmap"("isPublic");
CREATE INDEX "PlacementRoadmapItem_roadmapId_idx" ON "public"."PlacementRoadmapItem"("roadmapId");
CREATE INDEX "PlacementQuestion_company_idx" ON "public"."PlacementQuestion"("company");
CREATE INDEX "PlacementQuestion_type_idx" ON "public"."PlacementQuestion"("type");
CREATE INDEX "PlacementQuestion_difficulty_idx" ON "public"."PlacementQuestion"("difficulty");
CREATE INDEX "PlacementQuestion_isActive_idx" ON "public"."PlacementQuestion"("isActive");
