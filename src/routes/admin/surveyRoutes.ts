import { Router } from 'express';
import { Role } from '@prisma/client';
import { authMiddleware } from '../../middlewares/authMiddleware';
import { roleMiddleware } from '../../middlewares/roleMiddleware';
import { SurveyController } from '../../controllers/surveyController';

const router = Router();

router.use(authMiddleware);
router.use(roleMiddleware([Role.SUPER_ADMIN, Role.PLATFORM_ADMIN, Role.HR, Role.ADMIN]));

// Dashboard & Survey Management
router.get('/stats', SurveyController.getStats);
router.get('/', SurveyController.listSurveys);
router.post('/', SurveyController.createSurvey);
router.put('/:id', SurveyController.updateSurvey);
router.patch('/:id/status', SurveyController.updateSurveyStatus);
router.delete('/:id', SurveyController.deleteSurvey);

// Submission Management & Exports
router.get('/submissions', SurveyController.listSubmissions);
router.get('/submissions/export', SurveyController.exportSubmissions);
router.get('/submissions/:submissionId', SurveyController.getSubmissionById);
router.patch('/submissions/:submissionId/review', SurveyController.reviewSubmission);

export default router;
