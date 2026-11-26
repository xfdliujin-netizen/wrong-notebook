-- AlterTable: PracticeRecord learning-loop fields (all nullable / defaulted for legacy rows)
ALTER TABLE "PracticeRecord" ADD COLUMN "errorItemId" TEXT REFERENCES "ErrorItem" ("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PracticeRecord" ADD COLUMN "selfRating" TEXT;
ALTER TABLE "PracticeRecord" ADD COLUMN "aiScore" INTEGER;
ALTER TABLE "PracticeRecord" ADD COLUMN "aiFeedback" TEXT;
ALTER TABLE "PracticeRecord" ADD COLUMN "questionText" TEXT;
ALTER TABLE "PracticeRecord" ADD COLUMN "answerText" TEXT;
ALTER TABLE "PracticeRecord" ADD COLUMN "analysis" TEXT;
ALTER TABLE "PracticeRecord" ADD COLUMN "userAnswer" TEXT;
ALTER TABLE "PracticeRecord" ADD COLUMN "userNotes" TEXT;
ALTER TABLE "PracticeRecord" ADD COLUMN "knowledgePoints" TEXT;
ALTER TABLE "PracticeRecord" ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'similar';
ALTER TABLE "PracticeRecord" ADD COLUMN "examPaperItemId" TEXT;

-- CreateTable
CREATE TABLE "ExamPaper" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "subject" TEXT,
    "subjectId" TEXT,
    "strategy" TEXT NOT NULL DEFAULT 'adaptive',
    "status" TEXT NOT NULL DEFAULT 'draft',
    "targetTags" TEXT,
    "profileSnapshot" TEXT,
    "totalScore" INTEGER NOT NULL DEFAULT 100,
    "earnedScore" INTEGER,
    "correctCount" INTEGER NOT NULL DEFAULT 0,
    "totalCount" INTEGER NOT NULL DEFAULT 0,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ExamPaper_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ExamPaperItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "paperId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "itemType" TEXT NOT NULL DEFAULT 'targeted_variant',
    "difficulty" TEXT NOT NULL DEFAULT 'medium',
    "points" INTEGER NOT NULL DEFAULT 10,
    "sourceErrorId" TEXT,
    "questionText" TEXT NOT NULL,
    "answerText" TEXT NOT NULL,
    "analysis" TEXT NOT NULL,
    "knowledgePoints" TEXT,
    "targetReason" TEXT,
    "originalImageUrl" TEXT,
    "userAnswer" TEXT,
    "userNotes" TEXT,
    "isCorrect" BOOLEAN,
    "selfRating" TEXT,
    "earnedPoints" INTEGER,
    "aiFeedback" TEXT,
    "savedToErrorId" TEXT,
    "answeredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ExamPaperItem_paperId_fkey" FOREIGN KEY ("paperId") REFERENCES "ExamPaper" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "PracticeRecord_userId_createdAt_idx" ON "PracticeRecord"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "PracticeRecord_errorItemId_createdAt_idx" ON "PracticeRecord"("errorItemId", "createdAt");

-- CreateIndex
CREATE INDEX "ExamPaper_userId_createdAt_idx" ON "ExamPaper"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ExamPaper_userId_status_idx" ON "ExamPaper"("userId", "status");

-- CreateIndex
CREATE INDEX "ExamPaperItem_paperId_orderIndex_idx" ON "ExamPaperItem"("paperId", "orderIndex");
