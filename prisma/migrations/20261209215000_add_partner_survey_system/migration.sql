-- CreateTable
CREATE TABLE "PartnerSurvey" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "publicToken" TEXT NOT NULL,
    "isPublished" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "expiresAt" TIMESTAMP(3),
    "createdBy" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerSurvey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSurveySubmission" (
    "id" SERIAL NOT NULL,
    "submissionCode" TEXT NOT NULL,
    "surveyId" INTEGER NOT NULL,
    "organizationName" TEXT NOT NULL,
    "organizationType" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "websiteOrSocial" TEXT,
    "contactPersonName" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "mobileNumber" TEXT NOT NULL,
    "whatsappNumber" TEXT,
    "email" TEXT NOT NULL,
    "collaborationInterests" TEXT[],
    "expectedParticipants" TEXT,
    "preferredDatePeriod" TEXT,
    "eventActivityName" TEXT,
    "additionalNotes" TEXT,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "authorizedPersonName" TEXT NOT NULL,
    "submissionFormDate" TEXT NOT NULL,
    "hopkidRepresentative" TEXT,
    "authorizedSignature" TEXT NOT NULL,
    "reviewStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "reviewedBy" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "internalNotes" TEXT,
    "idempotencyKey" TEXT,
    "submitterIpHash" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PartnerSurveySubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartnerSurveyReviewHistory" (
    "id" SERIAL NOT NULL,
    "submissionId" INTEGER NOT NULL,
    "previousStatus" TEXT,
    "newStatus" TEXT NOT NULL,
    "notes" TEXT,
    "reviewedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartnerSurveyReviewHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSurvey_publicToken_key" ON "PartnerSurvey"("publicToken");
CREATE INDEX "PartnerSurvey_publicToken_idx" ON "PartnerSurvey"("publicToken");
CREATE INDEX "PartnerSurvey_isPublished_isActive_idx" ON "PartnerSurvey"("isPublished", "isActive");
CREATE INDEX "PartnerSurvey_createdAt_idx" ON "PartnerSurvey"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PartnerSurveySubmission_submissionCode_key" ON "PartnerSurveySubmission"("submissionCode");
CREATE UNIQUE INDEX "PartnerSurveySubmission_idempotencyKey_key" ON "PartnerSurveySubmission"("idempotencyKey");
CREATE INDEX "PartnerSurveySubmission_surveyId_idx" ON "PartnerSurveySubmission"("surveyId");
CREATE INDEX "PartnerSurveySubmission_reviewStatus_idx" ON "PartnerSurveySubmission"("reviewStatus");
CREATE INDEX "PartnerSurveySubmission_organizationType_idx" ON "PartnerSurveySubmission"("organizationType");
CREATE INDEX "PartnerSurveySubmission_city_idx" ON "PartnerSurveySubmission"("city");
CREATE INDEX "PartnerSurveySubmission_submittedAt_idx" ON "PartnerSurveySubmission"("submittedAt");
CREATE INDEX "PartnerSurveySubmission_surveyId_mobileNumber_email_idx" ON "PartnerSurveySubmission"("surveyId", "mobileNumber", "email");

-- CreateIndex
CREATE INDEX "PartnerSurveyReviewHistory_submissionId_idx" ON "PartnerSurveyReviewHistory"("submissionId");
CREATE INDEX "PartnerSurveyReviewHistory_createdAt_idx" ON "PartnerSurveyReviewHistory"("createdAt");

-- AddForeignKey
ALTER TABLE "PartnerSurveySubmission" ADD CONSTRAINT "PartnerSurveySubmission_surveyId_fkey" FOREIGN KEY ("surveyId") REFERENCES "PartnerSurvey"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PartnerSurveyReviewHistory" ADD CONSTRAINT "PartnerSurveyReviewHistory_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "PartnerSurveySubmission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
