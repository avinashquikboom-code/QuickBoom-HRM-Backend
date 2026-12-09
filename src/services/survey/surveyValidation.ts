/**
 * Validation & Sanitization for Public Partner Survey System
 */

export const ORGANIZATION_TYPES = [
  'School',
  'Residential Society',
  'Hospital / Clinic',
  'Other',
] as const;

export const COLLABORATION_INTERESTS = [
  'Event Collaboration',
  'Product Sponsorship',
  'Promotional Partnership',
  'Discount / Shopping Vouchers',
  'Long-term Partnership',
  'Other',
] as const;

export const REVIEW_STATUSES = [
  'PENDING',
  'REVIEWED',
  'CONTACTED',
  'APPROVED',
  'REJECTED',
] as const;

export type OrganizationType = (typeof ORGANIZATION_TYPES)[number];
export type CollaborationInterest = (typeof COLLABORATION_INTERESTS)[number];
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export class SurveyValidationError extends Error {
  public readonly statusCode: number;
  public readonly fieldErrors?: Record<string, string>;

  constructor(message: string, statusCode = 400, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = 'SurveyValidationError';
    this.statusCode = statusCode;
    this.fieldErrors = fieldErrors;
  }
}

/**
 * Strips HTML tags and control characters from untrusted user input.
 */
export function sanitizeText(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val
    .replace(/<[^>]*>/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLen);
}

/**
 * Normalizes a phone number and checks 10-15 digits.
 */
export function normalizePhone(val: unknown): string {
  if (typeof val !== 'string') return '';
  const cleaned = val.replace(/[^\d+]/g, '').trim();
  return cleaned;
}

export function isValidPhone(phone: string): boolean {
  const digitsOnly = phone.replace(/\D/g, '');
  return digitsOnly.length >= 10 && digitsOnly.length <= 15;
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export interface ValidatedSurveyInput {
  title: string;
  description: string | null;
  isPublished?: boolean;
  isActive?: boolean;
  expiresAt?: Date | null;
}

export function validateSurveyPayload(body: any, isCreate = true): ValidatedSurveyInput {
  const errors: Record<string, string> = {};
  const title = sanitizeText(body?.title, 200);
  const descriptionRaw = sanitizeText(body?.description, 1500);

  if (isCreate && (!title || title.length < 3)) {
    errors.title = 'Survey title must be at least 3 characters.';
  } else if (!isCreate && body?.title !== undefined && title.length < 3) {
    errors.title = 'Survey title must be at least 3 characters.';
  }

  let expiresAt: Date | null | undefined = undefined;
  if (body?.expiresAt !== undefined) {
    if (body.expiresAt === null || body.expiresAt === '') {
      expiresAt = null;
    } else {
      const parsed = new Date(String(body.expiresAt));
      if (isNaN(parsed.getTime())) {
        errors.expiresAt = 'Invalid expiration date.';
      } else {
        expiresAt = parsed;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    throw new SurveyValidationError('Invalid survey details.', 400, errors);
  }

  return {
    title,
    description: descriptionRaw || null,
    isPublished: typeof body?.isPublished === 'boolean' ? body.isPublished : undefined,
    isActive: typeof body?.isActive === 'boolean' ? body.isActive : undefined,
    expiresAt,
  };
}

export interface ValidatedSubmissionInput {
  organizationName: string;
  organizationType: OrganizationType;
  address: string;
  city: string;
  websiteOrSocial: string | null;
  contactPersonName: string;
  designation: string;
  mobileNumber: string;
  whatsappNumber: string | null;
  email: string;
  collaborationInterests: CollaborationInterest[];
  expectedParticipants: string | null;
  preferredDatePeriod: string | null;
  eventActivityName: string | null;
  additionalNotes: string | null;
  confirmed: boolean;
  authorizedPersonName: string;
  submissionFormDate: string;
  hopkidRepresentative: string | null;
  authorizedSignature: string;
  idempotencyKey: string | null;
}

export function validatePublicSubmission(body: any): ValidatedSubmissionInput {
  // Honeypot anti-spam check
  if (body?.website_hp || body?._hp) {
    throw new SurveyValidationError('Spam submission detected.', 400);
  }

  const errors: Record<string, string> = {};

  // Section 1: Organization Details
  const organizationName = sanitizeText(body?.organizationName, 200);
  if (organizationName.length < 2) {
    errors.organizationName = 'Organization / Institution Name is required.';
  }

  const organizationType = sanitizeText(body?.organizationType, 60) as OrganizationType;
  if (!ORGANIZATION_TYPES.includes(organizationType)) {
    errors.organizationType = 'Please select a valid Organization Type.';
  }

  const address = sanitizeText(body?.address, 500);
  if (address.length < 5) {
    errors.address = 'Address is required (minimum 5 characters).';
  }

  const city = sanitizeText(body?.city, 120);
  if (city.length < 2) {
    errors.city = 'City is required.';
  }

  const websiteOrSocial = sanitizeText(body?.websiteOrSocial, 300) || null;

  // Section 2: Contact Person Details
  const contactPersonName = sanitizeText(body?.contactPersonName, 150);
  if (contactPersonName.length < 2) {
    errors.contactPersonName = 'Contact Person Name is required.';
  }

  const designation = sanitizeText(body?.designation, 120);
  if (designation.length < 2) {
    errors.designation = 'Designation is required.';
  }

  const mobileNumber = normalizePhone(body?.mobileNumber);
  if (!isValidPhone(mobileNumber)) {
    errors.mobileNumber = 'Please enter a valid 10–15 digit Mobile Number.';
  }

  const whatsappRaw = normalizePhone(body?.whatsappNumber);
  let whatsappNumber: string | null = null;
  if (whatsappRaw) {
    if (!isValidPhone(whatsappRaw)) {
      errors.whatsappNumber = 'Please enter a valid 10–15 digit WhatsApp Number.';
    } else {
      whatsappNumber = whatsappRaw;
    }
  }

  const email = sanitizeText(body?.email, 180).toLowerCase();
  if (!isValidEmail(email)) {
    errors.email = 'Please enter a valid Email Address.';
  }

  // Section 3: Collaboration Details
  const rawInterests = Array.isArray(body?.collaborationInterests) ? body.collaborationInterests : [];
  const collaborationInterests = Array.from(
    new Set(
      rawInterests
        .map((x: unknown) => sanitizeText(x, 80))
        .filter((x: string): x is CollaborationInterest =>
          COLLABORATION_INTERESTS.includes(x as CollaborationInterest)
        )
    )
  ) as CollaborationInterest[];

  if (collaborationInterests.length === 0) {
    errors.collaborationInterests = 'Please select at least one collaboration interest.';
  }

  const expectedParticipants = sanitizeText(body?.expectedParticipants, 100) || null;
  const preferredDatePeriod = sanitizeText(body?.preferredDatePeriod, 150) || null;
  const eventActivityName = sanitizeText(body?.eventActivityName, 200) || null;
  const additionalNotes = sanitizeText(body?.additionalNotes, 2000) || null;

  // Section 4: Confirmation & Authorization
  const confirmed = body?.confirmed === true;
  if (!confirmed) {
    errors.confirmed = 'You must confirm the details and agree to be contacted by HopKid.';
  }

  const authorizedPersonName = sanitizeText(body?.authorizedPersonName, 150);
  if (authorizedPersonName.length < 2) {
    errors.authorizedPersonName = 'Authorized Person Name is required.';
  }

  const submissionFormDate = sanitizeText(body?.submissionFormDate, 30);
  if (!submissionFormDate || isNaN(new Date(submissionFormDate).getTime())) {
    errors.submissionFormDate = 'A valid Date is required.';
  }

  const hopkidRepresentative = sanitizeText(body?.hopkidRepresentative, 150) || null;

  const authorizedSignature = sanitizeText(body?.authorizedSignature, 150);
  if (authorizedSignature.length < 2) {
    errors.authorizedSignature = 'Authorized Signature / Name is required.';
  }

  const idempotencyKey = sanitizeText(body?.idempotencyKey, 120) || null;

  if (Object.keys(errors).length > 0) {
    throw new SurveyValidationError('Please fix the highlighted form errors.', 400, errors);
  }

  return {
    organizationName,
    organizationType,
    address,
    city,
    websiteOrSocial,
    contactPersonName,
    designation,
    mobileNumber,
    whatsappNumber,
    email,
    collaborationInterests,
    expectedParticipants,
    preferredDatePeriod,
    eventActivityName,
    additionalNotes,
    confirmed,
    authorizedPersonName,
    submissionFormDate,
    hopkidRepresentative,
    authorizedSignature,
    idempotencyKey,
  };
}

export function validateReviewUpdate(body: any): {
  reviewStatus: ReviewStatus;
  internalNotes: string | null;
} {
  const reviewStatus = sanitizeText(body?.reviewStatus, 40).toUpperCase() as ReviewStatus;
  if (!REVIEW_STATUSES.includes(reviewStatus)) {
    throw new SurveyValidationError('Invalid review status.', 400, {
      reviewStatus: `Status must be one of: ${REVIEW_STATUSES.join(', ')}`,
    });
  }
  const internalNotes = sanitizeText(body?.internalNotes, 3000) || null;
  return { reviewStatus, internalNotes };
}
