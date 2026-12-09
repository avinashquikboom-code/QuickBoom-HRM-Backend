import { Router } from 'express';
import { SurveyController } from '../controllers/surveyController';
import { publicSurveyRateLimit } from '../middlewares/publicSurveyRateLimit';

const router = Router();

// Public unauthenticated endpoints for external partner survey respondents
router.get('/:token', publicSurveyRateLimit('read'), SurveyController.getPublicSurvey);
router.post('/:token/submit', publicSurveyRateLimit('submit'), SurveyController.submitPublicSurvey);

export default router;
