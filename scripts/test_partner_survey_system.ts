import assert from 'node:assert/strict';
import express from 'express';
import publicSurveyRoutes from '../src/routes/publicSurveyRoutes';
import adminSurveyRoutes from '../src/routes/admin/surveyRoutes';
import {
  validatePublicSubmission,
  validateSurveyPayload,
  validateReviewUpdate,
  SurveyValidationError,
} from '../src/services/survey/surveyValidation';
import { signAccessToken } from '../src/utils/jwt';
import { prisma } from '../src/utils/db';

async function runTests() {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🧪 PARTNER SURVEY SYSTEM VALIDATION & SECURITY TEST SUITE');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

  // 1. Validation & Sanitization Unit Tests
  console.log('1. Testing Survey & Submission Validation + Sanitization...');
  const validSurvey = validateSurveyPayload({
    title: '  <b>HopKid Partner Registration</b>  ',
    description: '<script>alert(1)</script>Partner with us!',
    isPublished: true,
    isActive: true,
  });
  assert.equal(validSurvey.title, 'HopKid Partner Registration');
  assert.equal(validSurvey.description, 'alert(1)Partner with us!');

  // Honeypot rejection
  assert.throws(
    () =>
      validatePublicSubmission({
        website_hp: 'http://spam.example.com',
      }),
    SurveyValidationError
  );

  // Invalid phone & email & unconfirmed rejection
  try {
    validatePublicSubmission({
      organizationName: 'ABC School',
      organizationType: 'School',
      address: '123 Main Road',
      city: 'Surat',
      contactPersonName: 'Riya Patel',
      designation: 'Principal',
      mobileNumber: '123',
      email: 'not-an-email',
      collaborationInterests: ['Event Collaboration'],
      confirmed: false,
      authorizedPersonName: 'Riya Patel',
      submissionFormDate: '2026-12-09',
      authorizedSignature: 'Riya Patel',
    });
    assert.fail('Should reject invalid mobile, email, and unconfirmed submission');
  } catch (err: any) {
    assert(err instanceof SurveyValidationError);
    assert(err.fieldErrors?.mobileNumber, 'Expected mobileNumber error');
    assert(err.fieldErrors?.email, 'Expected email error');
    assert(err.fieldErrors?.confirmed, 'Expected confirmed error');
  }

  // Valid submission sanitization
  const cleanSub = validatePublicSubmission({
    organizationName: '<i>Little Stars</i> School',
    organizationType: 'School',
    address: 'Ring Road, Vesu',
    city: 'Surat',
    websiteOrSocial: 'https://littlestars.example.com',
    contactPersonName: 'Riya Patel',
    designation: 'Principal',
    mobileNumber: '+91 98765 43210',
    whatsappNumber: '9876543210',
    email: 'Riya@LittleStars.EDU ',
    collaborationInterests: ['Event Collaboration', 'Product Sponsorship'],
    expectedParticipants: '300 Children',
    preferredDatePeriod: 'Jan 2027',
    eventActivityName: 'Annual Sports Day',
    additionalNotes: 'Need gift hampers',
    confirmed: true,
    authorizedPersonName: 'Riya Patel',
    submissionFormDate: '2026-12-09',
    hopkidRepresentative: 'Amit Shah',
    authorizedSignature: 'Riya Patel',
    idempotencyKey: 'test-idem-1',
  });
  assert.equal(cleanSub.organizationName, 'Little Stars School');
  assert.equal(cleanSub.email, 'riya@littlestars.edu');
  assert.equal(cleanSub.mobileNumber, '+919876543210');

  const reviewCheck = validateReviewUpdate({
    reviewStatus: 'reviewed',
    internalNotes: '<b>Called</b> and scheduled meeting.',
  });
  assert.equal(reviewCheck.reviewStatus, 'REVIEWED');
  assert.equal(reviewCheck.internalNotes, 'Called and scheduled meeting.');
  console.log('   ✅ Input validation, sanitization, and anti-spam checks PASSED.');

  // 2. Express RBAC & Public Route Isolation Tests
  console.log('\n2. Testing Express RBAC & Public Route Isolation...');
  const app = express();
  app.use(express.json());
  app.use('/api/public/survey', publicSurveyRoutes);
  app.use('/api/admin/surveys', adminSurveyRoutes);
  app.use('/api/v1/admin/surveys', adminSurveyRoutes);
  app.use('/api/hr/surveys', adminSurveyRoutes);

  const server = app.listen(0);
  const port = (server.address() as any).port;
  const baseUrl = `http://localhost:${port}`;

  try {
    // Unauthenticated access to HR/Admin survey endpoints must return 401
    for (const path of ['/api/admin/surveys', '/api/v1/admin/surveys/stats', '/api/hr/surveys/submissions']) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 401, `${path} must return 401 without auth`);
    }
    console.log('   ✅ Unauthenticated HR/Admin survey routes correctly returned 401.');

    // Public route with invalid/missing token should NOT require auth (returns 404 or 500 if DB offline, never 401)
    const pubRes = await fetch(`${baseUrl}/api/public/survey/nonexistent-token-xyz`);
    assert.notEqual(pubRes.status, 401, 'Public survey route must never return 401');

    // Employee JWT on admin survey route must be rejected with 401/403
    const empToken = signAccessToken({ id: 999999, email: 'emp@test.local', role: 'EMPLOYEE' });
    const empRes = await fetch(`${baseUrl}/api/admin/surveys`, {
      headers: { Authorization: `Bearer ${empToken}` },
    });
    assert([401, 403].includes(empRes.status), `EMPLOYEE role must be blocked (got ${empRes.status})`);
    console.log('   ✅ EMPLOYEE role correctly blocked from HR survey management endpoints.');

    // Optional live DB end-to-end check if PostgreSQL is reachable
    let dbAvailable = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      dbAvailable = true;
    } catch {
      console.log('   ⚠️ Local PostgreSQL unavailable; skipping live DB roundtrip (unit + RBAC tests passed).');
    }

    if (dbAvailable) {
      console.log('\n3. Running Live PostgreSQL End-to-End Survey Flow...');
      const empCountBefore = await prisma.employee.count();
      const dbAdmin = await prisma.user.findFirst({
        where: { role: { in: ['SUPER_ADMIN', 'ADMIN', 'HR'] }, isActive: true },
      });
      assert(dbAdmin, 'Expected an active admin/HR user in DB');
      const adminToken = signAccessToken({ id: dbAdmin.id, email: dbAdmin.email, role: dbAdmin.role });

      // Create survey
      const createRes = await fetch(`${baseUrl}/api/v1/admin/surveys`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          title: `Test Partner Survey ${Date.now()}`,
          description: 'Automated test survey',
          isPublished: true,
          isActive: true,
        }),
      });
      assert.equal(createRes.status, 201);
      const created = (await createRes.json()).data;
      assert(created.publicToken);

      // Fetch public survey without auth
      const getPub = await fetch(`${baseUrl}/api/public/survey/${created.publicToken}`);
      assert.equal(getPub.status, 200);

      // Submit public survey without auth
      const subRes = await fetch(`${baseUrl}/api/public/survey/${created.publicToken}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationName: 'Test School',
          organizationType: 'School',
          address: '101 Test Lane',
          city: 'Surat',
          contactPersonName: 'Test Contact',
          designation: 'Principal',
          mobileNumber: '9876543210',
          email: 'test@school.org',
          collaborationInterests: ['Event Collaboration'],
          confirmed: true,
          authorizedPersonName: 'Test Contact',
          submissionFormDate: '2026-12-09',
          authorizedSignature: 'Test Contact',
          idempotencyKey: `idem-${Date.now()}`,
        }),
      });
      assert.equal(subRes.status, 201);

      // Verify Employee table untouched
      const empCountAfter = await prisma.employee.count();
      assert.equal(empCountAfter, empCountBefore, 'Survey submission must NOT create Employee rows');

      // Clean up test survey (cascades submission)
      await prisma.partnerSurvey.delete({ where: { id: created.id } });
      console.log('   ✅ Live DB end-to-end survey flow PASSED & cleaned up.');
    }
  } finally {
    server.close();
    await prisma.$disconnect();
  }

  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🎉 ALL PARTNER SURVEY SYSTEM TESTS PASSED');
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
