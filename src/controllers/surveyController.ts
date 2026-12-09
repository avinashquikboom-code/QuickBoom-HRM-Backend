import { Request, Response } from 'express';
import { AuthenticatedRequest } from '../middlewares/authMiddleware';
import { surveyService } from '../services/survey/surveyService';
import { SurveyValidationError } from '../services/survey/surveyValidation';

function handleSurveyError(res: Response, error: unknown, fallback = 'Survey operation failed') {
  if (error instanceof SurveyValidationError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
      fieldErrors: error.fieldErrors,
    });
  }
  console.error('[SurveyController] Unexpected error:', error);
  return res.status(500).json({
    success: false,
    message: fallback,
  });
}

export class SurveyController {
  // ─── Public Endpoints (No Auth) ───────────────────────────────────────────

  public static async getPublicSurvey(req: Request, res: Response) {
    try {
      const token = String(req.params.token || '');
      const data = await surveyService.getPublicSurveyByToken(token);
      return res.json({ success: true, data });
    } catch (error) {
      return handleSurveyError(res, error, 'Unable to load survey.');
    }
  }

  public static async submitPublicSurvey(req: Request, res: Response) {
    try {
      const token = String(req.params.token || '');
      const clientIp =
        (typeof req.headers['x-forwarded-for'] === 'string'
          ? req.headers['x-forwarded-for'].split(',')[0].trim()
          : req.ip) || undefined;

      const result = await surveyService.submitPublicSurvey(token, req.body, clientIp);
      return res.status(201).json({
        success: true,
        message: result.duplicatePrevented
          ? 'Your survey response was already recorded.'
          : 'Thank you! Your HopKid Partner Registration Form has been submitted successfully.',
        data: result,
      });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to submit survey.');
    }
  }

  // ─── Admin / HR Endpoints (Authenticated + RBAC) ──────────────────────────

  public static async getStats(_req: AuthenticatedRequest, res: Response) {
    try {
      const data = await surveyService.getDashboardStats();
      return res.json({ success: true, data });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to fetch survey dashboard stats.');
    }
  }

  public static async listSurveys(_req: AuthenticatedRequest, res: Response) {
    try {
      const data = await surveyService.listSurveys();
      return res.json({ success: true, data });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to fetch surveys.');
    }
  }

  public static async createSurvey(req: AuthenticatedRequest, res: Response) {
    try {
      const data = await surveyService.createSurvey(req.body, req.user?.id);
      return res.status(201).json({
        success: true,
        message: 'Survey created successfully.',
        data,
      });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to create survey.');
    }
  }

  public static async updateSurvey(req: AuthenticatedRequest, res: Response) {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) {
        return res.status(400).json({ success: false, message: 'Invalid survey ID.' });
      }
      const data = await surveyService.updateSurvey(id, req.body);
      return res.json({
        success: true,
        message: 'Survey updated successfully.',
        data,
      });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to update survey.');
    }
  }

  public static async updateSurveyStatus(req: AuthenticatedRequest, res: Response) {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) {
        return res.status(400).json({ success: false, message: 'Invalid survey ID.' });
      }
      const data = await surveyService.updateSurveyStatus(id, req.body || {});
      return res.json({
        success: true,
        message: 'Survey status updated successfully.',
        data,
      });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to update survey status.');
    }
  }

  public static async deleteSurvey(req: AuthenticatedRequest, res: Response) {
    try {
      const id = parseInt(String(req.params.id), 10);
      if (isNaN(id)) {
        return res.status(400).json({ success: false, message: 'Invalid survey ID.' });
      }
      const archiveOnly = req.query.archive === 'true';
      const result = await surveyService.deleteSurvey(id, archiveOnly);
      return res.json({
        success: true,
        message: result.message,
        data: result,
      });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to delete survey.');
    }
  }

  public static async listSubmissions(req: AuthenticatedRequest, res: Response) {
    try {
      const data = await surveyService.listSubmissions({
        surveyId: req.query.surveyId ? Number(req.query.surveyId) : undefined,
        fromDate: req.query.fromDate as string | undefined,
        toDate: req.query.toDate as string | undefined,
        organizationType: req.query.organizationType as string | undefined,
        city: req.query.city as string | undefined,
        reviewStatus: req.query.reviewStatus as string | undefined,
        collaborationInterest: req.query.collaborationInterest as string | undefined,
        search: req.query.search as string | undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        limit: req.query.limit ? Number(req.query.limit) : 25,
      });
      return res.json({ success: true, data });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to fetch survey submissions.');
    }
  }

  public static async getSubmissionById(req: AuthenticatedRequest, res: Response) {
    try {
      const submissionId = parseInt(String(req.params.submissionId), 10);
      if (isNaN(submissionId)) {
        return res.status(400).json({ success: false, message: 'Invalid submission ID.' });
      }
      const data = await surveyService.getSubmissionById(submissionId);
      return res.json({ success: true, data });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to fetch submission details.');
    }
  }

  public static async reviewSubmission(req: AuthenticatedRequest, res: Response) {
    try {
      const submissionId = parseInt(String(req.params.submissionId), 10);
      if (isNaN(submissionId)) {
        return res.status(400).json({ success: false, message: 'Invalid submission ID.' });
      }
      const reviewer =
        req.user?.email || `Admin #${req.user?.id || 'Unknown'}`;
      const data = await surveyService.reviewSubmission(submissionId, req.body, reviewer);
      return res.json({
        success: true,
        message: 'Submission review updated successfully.',
        data,
      });
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to update submission review.');
    }
  }

  public static async exportSubmissions(req: AuthenticatedRequest, res: Response) {
    try {
      const csv = await surveyService.exportSubmissionsCsv({
        surveyId: req.query.surveyId ? Number(req.query.surveyId) : undefined,
        fromDate: req.query.fromDate as string | undefined,
        toDate: req.query.toDate as string | undefined,
        organizationType: req.query.organizationType as string | undefined,
        city: req.query.city as string | undefined,
        reviewStatus: req.query.reviewStatus as string | undefined,
        collaborationInterest: req.query.collaborationInterest as string | undefined,
        search: req.query.search as string | undefined,
      });

      const dateStr = new Date().toISOString().split('T')[0];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="hopkid_partner_surveys_${dateStr}.csv"`
      );
      return res.send(csv);
    } catch (error) {
      return handleSurveyError(res, error, 'Failed to export survey submissions.');
    }
  }
}
