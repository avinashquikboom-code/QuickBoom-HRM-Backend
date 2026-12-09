import crypto from 'crypto';
import { prisma } from '../../utils/db';
import {
  SurveyValidationError,
  sanitizeText,
  validatePublicSubmission,
  validateReviewUpdate,
  validateSurveyPayload,
  REVIEW_STATUSES,
  ORGANIZATION_TYPES,
  COLLABORATION_INTERESTS,
} from './surveyValidation';

function hashIp(ip: string | undefined): string | null {
  if (!ip) return null;
  return crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16);
}

function generatePublicToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

function generateSubmissionCode(): string {
  const year = new Date().getFullYear();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `HKS-${year}-${rand}`;
}

export class SurveyService {
  // ─── HR Dashboard & Survey CRUD ───────────────────────────────────────────

  public async getDashboardStats() {
    const [
      totalSurveys,
      activeSurveys,
      publishedSurveys,
      totalSubmissions,
      pendingReviews,
      reviewedSubmissions,
      recentSubmissions,
    ] = await Promise.all([
      prisma.partnerSurvey.count(),
      prisma.partnerSurvey.count({ where: { isActive: true } }),
      prisma.partnerSurvey.count({ where: { isPublished: true, isActive: true } }),
      prisma.partnerSurveySubmission.count(),
      prisma.partnerSurveySubmission.count({ where: { reviewStatus: 'PENDING' } }),
      prisma.partnerSurveySubmission.count({
        where: { reviewStatus: { in: ['REVIEWED', 'CONTACTED', 'APPROVED', 'REJECTED'] } },
      }),
      prisma.partnerSurveySubmission.findMany({
        take: 8,
        orderBy: { submittedAt: 'desc' },
        select: {
          id: true,
          submissionCode: true,
          organizationName: true,
          organizationType: true,
          contactPersonName: true,
          city: true,
          reviewStatus: true,
          submittedAt: true,
          survey: {
            select: { id: true, title: true },
          },
        },
      }),
    ]);

    return {
      totalSurveys,
      activeSurveys,
      publishedSurveys,
      totalSubmissions,
      pendingReviews,
      reviewedSubmissions,
      recentSubmissions,
    };
  }

  public async listSurveys() {
    const surveys = await prisma.partnerSurvey.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: { submissions: true },
        },
      },
    });
    return surveys;
  }

  public async createSurvey(body: any, createdBy?: number) {
    const validated = validateSurveyPayload(body, true);
    const publicToken = generatePublicToken();

    return prisma.partnerSurvey.create({
      data: {
        title: validated.title,
        description: validated.description,
        publicToken,
        isPublished: validated.isPublished ?? false,
        isActive: validated.isActive ?? true,
        expiresAt: validated.expiresAt ?? null,
        createdBy: createdBy ?? null,
      },
      include: {
        _count: { select: { submissions: true } },
      },
    });
  }

  public async updateSurvey(id: number, body: any) {
    const existing = await prisma.partnerSurvey.findUnique({ where: { id } });
    if (!existing) {
      throw new SurveyValidationError('Survey not found.', 404);
    }

    const validated = validateSurveyPayload(body, false);
    const dataToUpdate: Record<string, any> = {};
    if (body?.title !== undefined) dataToUpdate.title = validated.title;
    if (body?.description !== undefined) dataToUpdate.description = validated.description;
    if (validated.isPublished !== undefined) dataToUpdate.isPublished = validated.isPublished;
    if (validated.isActive !== undefined) dataToUpdate.isActive = validated.isActive;
    if (validated.expiresAt !== undefined) dataToUpdate.expiresAt = validated.expiresAt;

    return prisma.partnerSurvey.update({
      where: { id },
      data: dataToUpdate,
      include: {
        _count: { select: { submissions: true } },
      },
    });
  }

  public async updateSurveyStatus(
    id: number,
    status: { isPublished?: boolean; isActive?: boolean }
  ) {
    const existing = await prisma.partnerSurvey.findUnique({ where: { id } });
    if (!existing) {
      throw new SurveyValidationError('Survey not found.', 404);
    }

    const data: Record<string, boolean> = {};
    if (typeof status.isPublished === 'boolean') data.isPublished = status.isPublished;
    if (typeof status.isActive === 'boolean') data.isActive = status.isActive;

    if (Object.keys(data).length === 0) {
      throw new SurveyValidationError('No status fields provided.', 400);
    }

    return prisma.partnerSurvey.update({
      where: { id },
      data,
      include: {
        _count: { select: { submissions: true } },
      },
    });
  }

  public async deleteSurvey(id: number, forceArchiveOnly = false) {
    const existing = await prisma.partnerSurvey.findUnique({
      where: { id },
      include: { _count: { select: { submissions: true } } },
    });

    if (!existing) {
      throw new SurveyValidationError('Survey not found.', 404);
    }

    if (existing._count.submissions > 0 || forceArchiveOnly) {
      // Safeguard: never silently destroy surveys that already have partner submissions.
      const archived = await prisma.partnerSurvey.update({
        where: { id },
        data: { isActive: false, isPublished: false },
        include: { _count: { select: { submissions: true } } },
      });
      return {
        action: 'archived' as const,
        message: 'Survey has existing submissions and was safely archived (deactivated & unpublished).',
        survey: archived,
      };
    }

    await prisma.partnerSurvey.delete({ where: { id } });
    return {
      action: 'deleted' as const,
      message: 'Survey deleted permanently.',
      survey: null,
    };
  }

  // ─── Public Survey Endpoints (No Auth Required) ───────────────────────────

  public async getPublicSurveyByToken(token: string) {
    const cleanToken = sanitizeText(token, 128);
    if (!cleanToken) {
      throw new SurveyValidationError('Invalid survey link.', 404);
    }

    const survey = await prisma.partnerSurvey.findUnique({
      where: { publicToken: cleanToken },
      select: {
        title: true,
        description: true,
        publicToken: true,
        isPublished: true,
        isActive: true,
        expiresAt: true,
      },
    });

    if (!survey || !survey.isPublished || !survey.isActive) {
      throw new SurveyValidationError(
        'This survey is currently unavailable or has been closed.',
        404
      );
    }

    if (survey.expiresAt && survey.expiresAt.getTime() < Date.now()) {
      throw new SurveyValidationError('This survey link has expired.', 410);
    }

    // Never expose internal DB IDs or HR metadata
    return {
      title: survey.title,
      description: survey.description,
      publicToken: survey.publicToken,
      organizationTypes: ORGANIZATION_TYPES,
      collaborationInterests: COLLABORATION_INTERESTS,
    };
  }

  public async submitPublicSurvey(token: string, body: any, clientIp?: string) {
    const cleanToken = sanitizeText(token, 128);
    if (!cleanToken) {
      throw new SurveyValidationError('Invalid survey link.', 404);
    }

    const survey = await prisma.partnerSurvey.findUnique({
      where: { publicToken: cleanToken },
      select: {
        id: true,
        isPublished: true,
        isActive: true,
        expiresAt: true,
      },
    });

    if (!survey || !survey.isPublished || !survey.isActive) {
      throw new SurveyValidationError(
        'This survey is not accepting responses.',
        404
      );
    }

    if (survey.expiresAt && survey.expiresAt.getTime() < Date.now()) {
      throw new SurveyValidationError('This survey has expired.', 410);
    }

    const validated = validatePublicSubmission(body);

    // 1. Idempotency check (prevents double-click / retry duplicates)
    if (validated.idempotencyKey) {
      const existingByKey = await prisma.partnerSurveySubmission.findUnique({
        where: { idempotencyKey: validated.idempotencyKey },
        select: { submissionCode: true, submittedAt: true },
      });
      if (existingByKey) {
        return {
          submissionCode: existingByKey.submissionCode,
          submittedAt: existingByKey.submittedAt,
          duplicatePrevented: true,
        };
      }
    }

    // 2. Time-window duplicate guard (5 minutes for same survey + mobile + email)
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    const recentDuplicate = await prisma.partnerSurveySubmission.findFirst({
      where: {
        surveyId: survey.id,
        mobileNumber: validated.mobileNumber,
        email: validated.email,
        submittedAt: { gte: fiveMinutesAgo },
      },
      select: { submissionCode: true, submittedAt: true },
    });

    if (recentDuplicate) {
      return {
        submissionCode: recentDuplicate.submissionCode,
        submittedAt: recentDuplicate.submittedAt,
        duplicatePrevented: true,
      };
    }

    const submission = await prisma.partnerSurveySubmission.create({
      data: {
        submissionCode: generateSubmissionCode(),
        surveyId: survey.id,
        organizationName: validated.organizationName,
        organizationType: validated.organizationType,
        address: validated.address,
        city: validated.city,
        websiteOrSocial: validated.websiteOrSocial,
        contactPersonName: validated.contactPersonName,
        designation: validated.designation,
        mobileNumber: validated.mobileNumber,
        whatsappNumber: validated.whatsappNumber,
        email: validated.email,
        collaborationInterests: validated.collaborationInterests,
        expectedParticipants: validated.expectedParticipants,
        preferredDatePeriod: validated.preferredDatePeriod,
        eventActivityName: validated.eventActivityName,
        additionalNotes: validated.additionalNotes,
        confirmed: validated.confirmed,
        authorizedPersonName: validated.authorizedPersonName,
        submissionFormDate: validated.submissionFormDate,
        hopkidRepresentative: validated.hopkidRepresentative,
        authorizedSignature: validated.authorizedSignature,
        idempotencyKey: validated.idempotencyKey,
        submitterIpHash: hashIp(clientIp),
        reviewStatus: 'PENDING',
      },
      select: {
        submissionCode: true,
        submittedAt: true,
      },
    });

    return {
      submissionCode: submission.submissionCode,
      submittedAt: submission.submittedAt,
      duplicatePrevented: false,
    };
  }

  // ─── HR Submission Management ─────────────────────────────────────────────

  private buildSubmissionWhere(filters: {
    surveyId?: number;
    fromDate?: string;
    toDate?: string;
    organizationType?: string;
    city?: string;
    reviewStatus?: string;
    collaborationInterest?: string;
    search?: string;
  }) {
    const where: Record<string, any> = {};

    if (filters.surveyId && !isNaN(filters.surveyId)) {
      where.surveyId = filters.surveyId;
    }

    if (filters.organizationType && filters.organizationType !== 'ALL') {
      where.organizationType = filters.organizationType;
    }

    if (filters.city && filters.city.trim()) {
      where.city = { contains: filters.city.trim(), mode: 'insensitive' };
    }

    if (
      filters.reviewStatus &&
      filters.reviewStatus !== 'ALL' &&
      REVIEW_STATUSES.includes(filters.reviewStatus.toUpperCase() as any)
    ) {
      where.reviewStatus = filters.reviewStatus.toUpperCase();
    }

    if (filters.collaborationInterest && filters.collaborationInterest !== 'ALL') {
      where.collaborationInterests = { has: filters.collaborationInterest };
    }

    if (filters.fromDate || filters.toDate) {
      where.submittedAt = {};
      if (filters.fromDate) {
        const start = new Date(filters.fromDate);
        if (!isNaN(start.getTime())) {
          start.setHours(0, 0, 0, 0);
          where.submittedAt.gte = start;
        }
      }
      if (filters.toDate) {
        const end = new Date(filters.toDate);
        if (!isNaN(end.getTime())) {
          end.setHours(23, 59, 59, 999);
          where.submittedAt.lte = end;
        }
      }
    }

    if (filters.search && filters.search.trim()) {
      const q = filters.search.trim();
      where.OR = [
        { submissionCode: { contains: q, mode: 'insensitive' } },
        { organizationName: { contains: q, mode: 'insensitive' } },
        { contactPersonName: { contains: q, mode: 'insensitive' } },
        { mobileNumber: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { city: { contains: q, mode: 'insensitive' } },
      ];
    }

    return where;
  }

  public async listSubmissions(query: {
    surveyId?: number;
    fromDate?: string;
    toDate?: string;
    organizationType?: string;
    city?: string;
    reviewStatus?: string;
    collaborationInterest?: string;
    search?: string;
    page?: number;
    limit?: number;
  }) {
    const where = this.buildSubmissionWhere(query);
    const page = Math.max(1, Number(query.page) || 1);
    const limit = Math.min(Math.max(1, Number(query.limit) || 25), 200);
    const skip = (page - 1) * limit;

    const [total, items] = await Promise.all([
      prisma.partnerSurveySubmission.count({ where }),
      prisma.partnerSurveySubmission.findMany({
        where,
        skip,
        take: limit,
        orderBy: { submittedAt: 'desc' },
        include: {
          survey: {
            select: { id: true, title: true },
          },
        },
      }),
    ]);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  public async getSubmissionById(submissionId: number) {
    const submission = await prisma.partnerSurveySubmission.findUnique({
      where: { id: submissionId },
      include: {
        survey: {
          select: { id: true, title: true, publicToken: true },
        },
        reviewHistory: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!submission) {
      throw new SurveyValidationError('Survey submission not found.', 404);
    }

    return submission;
  }

  public async reviewSubmission(submissionId: number, body: any, reviewerLabel: string) {
    const existing = await prisma.partnerSurveySubmission.findUnique({
      where: { id: submissionId },
    });

    if (!existing) {
      throw new SurveyValidationError('Survey submission not found.', 404);
    }

    const { reviewStatus, internalNotes } = validateReviewUpdate(body);

    const updated = await prisma.$transaction(async (tx) => {
      const sub = await tx.partnerSurveySubmission.update({
        where: { id: submissionId },
        data: {
          reviewStatus,
          internalNotes,
          reviewedBy: reviewerLabel,
          reviewedAt: new Date(),
        },
        include: {
          survey: { select: { id: true, title: true, publicToken: true } },
        },
      });

      await tx.partnerSurveyReviewHistory.create({
        data: {
          submissionId,
          previousStatus: existing.reviewStatus,
          newStatus: reviewStatus,
          notes: internalNotes,
          reviewedBy: reviewerLabel,
        },
      });

      const history = await tx.partnerSurveyReviewHistory.findMany({
        where: { submissionId },
        orderBy: { createdAt: 'desc' },
      });

      return { ...sub, reviewHistory: history };
    });

    return updated;
  }

  public async exportSubmissionsCsv(query: {
    surveyId?: number;
    fromDate?: string;
    toDate?: string;
    organizationType?: string;
    city?: string;
    reviewStatus?: string;
    collaborationInterest?: string;
    search?: string;
  }) {
    const where = this.buildSubmissionWhere(query);
    const rows = await prisma.partnerSurveySubmission.findMany({
      where,
      orderBy: { submittedAt: 'desc' },
      include: {
        survey: { select: { title: true } },
      },
    });

    const headers = [
      'Submission ID',
      'Survey Title',
      'Organization Name',
      'Organization Type',
      'Address',
      'City',
      'Website / Social Media',
      'Contact Person Name',
      'Designation',
      'Mobile Number',
      'WhatsApp Number',
      'Email Address',
      'Collaboration Interests',
      'Expected Participants',
      'Preferred Date / Period',
      'Event / Activity Name',
      'Requirements / Additional Notes',
      'Confirmed',
      'Authorized Person Name',
      'Form Date',
      'HopKid Representative',
      'Authorized Signature',
      'Review Status',
      'Reviewed By',
      'Reviewed At',
      'Internal HR Notes',
      'Submitted At',
    ];

    const escapeCsv = (v: unknown): string => {
      if (v === null || v === undefined) return '""';
      const str = String(v).replace(/"/g, '""');
      return `"${str}"`;
    };

    const lines = [headers.map(escapeCsv).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.submissionCode,
          r.survey?.title || '',
          r.organizationName,
          r.organizationType,
          r.address,
          r.city,
          r.websiteOrSocial || '',
          r.contactPersonName,
          r.designation,
          r.mobileNumber,
          r.whatsappNumber || '',
          r.email,
          (r.collaborationInterests || []).join('; '),
          r.expectedParticipants || '',
          r.preferredDatePeriod || '',
          r.eventActivityName || '',
          r.additionalNotes || '',
          r.confirmed ? 'Yes' : 'No',
          r.authorizedPersonName,
          r.submissionFormDate,
          r.hopkidRepresentative || '',
          r.authorizedSignature,
          r.reviewStatus,
          r.reviewedBy || '',
          r.reviewedAt ? r.reviewedAt.toISOString() : '',
          r.internalNotes || '',
          r.submittedAt.toISOString(),
        ]
          .map(escapeCsv)
          .join(',')
      );
    }

    return lines.join('\n');
  }
}

export const surveyService = new SurveyService();
