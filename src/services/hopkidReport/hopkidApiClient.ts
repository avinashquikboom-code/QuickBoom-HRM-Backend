import { getIntegrationSettings } from '../../utils/configService';

/**
 * HopKid Report API Client
 * Centralized, secure, read-only HTTP client for HopKid Report & Filter endpoints.
 * Base URL: https://hopkidapi.3dweb.in/api/
 */

export class HopKidReportError extends Error {
  public readonly statusCode: number;
  public readonly errorCode: string;
  public readonly upstreamMessage?: string;

  constructor(message: string, statusCode = 500, errorCode = 'ERR_HOPKID_REPORT', upstreamMessage?: string) {
    super(message);
    this.name = 'HopKidReportError';
    this.statusCode = statusCode;
    this.errorCode = errorCode;
    this.upstreamMessage = upstreamMessage;
  }
}

export interface HopKidEnvelope<T = any> {
  success: boolean;
  message?: string;
  data: T;
  statusCode?: number;
  statusValueCode?: number;
}

const DEFAULT_BASE_URL = 'https://hopkidapi.3dweb.in/api/';
const DEFAULT_TIMEOUT_MS = 45000;

export class HopKidApiClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;

  constructor(baseUrl = DEFAULT_BASE_URL, timeoutMs = DEFAULT_TIMEOUT_MS) {
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
    this.timeoutMs = timeoutMs;
  }

  /**
   * Retrieves the API key from environment variables.
   * Priority: HOPKID_REPORT_API_KEY, fallback to HOPKID_API_KEY.
   */
  public async getApiKey(): Promise<string> {
    const envKey = (process.env.HOPKID_REPORT_API_KEY || process.env.HOPKID_API_KEY || '').trim();
    if (envKey) return envKey;

    // The app already supports managing the HopKid credential through its
    // integration settings. Reuse it for reports when no report-specific env
    // key is configured, so production does not depend on duplicate secrets.
    const settings = await getIntegrationSettings();
    return settings.hopkidApiKey.trim();
  }

  /**
   * Builds the full URL ensuring no duplicate or missing slashes.
   */
  private buildUrl(endpoint: string, queryParams?: Record<string, string | number | boolean | undefined | null>): string {
    const cleanEndpoint = endpoint.startsWith('/') ? endpoint.slice(1) : endpoint;
    const url = new URL(cleanEndpoint, this.baseUrl);

    if (queryParams) {
      for (const [k, v] of Object.entries(queryParams)) {
        if (v !== undefined && v !== null && v !== '') {
          url.searchParams.set(k, String(v));
        }
      }
    }

    return url.toString();
  }

  /**
   * Performs an authenticated GET request.
   */
  public async get<T = any>(
    endpoint: string,
    queryParams?: Record<string, string | number | boolean | undefined | null>
  ): Promise<HopKidEnvelope<T>> {
    return this.request<T>('GET', endpoint, { queryParams });
  }

  /**
   * Performs an authenticated POST request.
   */
  public async post<T = any>(
    endpoint: string,
    body?: any,
    queryParams?: Record<string, string | number | boolean | undefined | null>,
    timeoutMs?: number
  ): Promise<HopKidEnvelope<T>> {
    return this.request<T>('POST', endpoint, { body, queryParams, timeoutMs });
  }

  /**
   * Core request dispatcher with validation, error translation, and logging.
   */
  private async request<T = any>(
    method: 'GET' | 'POST',
    endpoint: string,
    options: {
      body?: any;
      queryParams?: Record<string, string | number | boolean | undefined | null>;
      timeoutMs?: number;
    } = {}
  ): Promise<HopKidEnvelope<T>> {
    const apiKey = await this.getApiKey();

    if (!apiKey) {
      console.error('[HopKidApiClient] Request rejected: report API key is not configured.');
      throw new HopKidReportError(
        'HopKid Reports are unavailable because HOPKID_REPORT_API_KEY is not configured in the backend environment.',
        503,
        'ERR_MISSING_API_KEY'
      );
    }

    const effectiveTimeoutMs = options.timeoutMs ?? this.timeoutMs;
    const fullUrl = this.buildUrl(endpoint, options.queryParams);
    const controller = new AbortController();
    const timeoutTimer = setTimeout(() => controller.abort(), effectiveTimeoutMs);

    const headers: Record<string, string> = {
      'Accept': 'application/json',
      'X-Api-Key': apiKey,
    };

    let serializedBody: string | undefined;
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json';
      serializedBody = options.body !== undefined ? JSON.stringify(options.body) : '{}';
    }

    const startTime = Date.now();
    try {
      console.info(`[HopKidApiClient] -> ${method} ${endpoint}`, {
        queryParams: options.queryParams || null,
        body: method === 'POST' ? (options.body ?? {}) : undefined,
        timeoutMs: effectiveTimeoutMs,
      });

      const response = await fetch(fullUrl, {
        method,
        headers,
        body: serializedBody,
        signal: controller.signal,
      });

      const durationMs = Date.now() - startTime;
      console.info(`[HopKidApiClient] <- ${method} ${endpoint} HTTP ${response.status} (${durationMs}ms)`);

      if (response.status === 401) {
        console.error('[HopKidApiClient] Upstream authentication rejected', { method, endpoint, status: response.status, durationMs });
        throw new HopKidReportError(
          'HopKid API rejected credentials (401 Unauthorized). Verify that HOPKID_REPORT_API_KEY is valid and authorized for reports.',
          401,
          'ERR_UNAUTHORIZED'
        );
      }

      if (response.status === 404) {
        console.error('[HopKidApiClient] Upstream endpoint not found', { method, endpoint, status: response.status, durationMs });
        throw new HopKidReportError(
          `HopKid endpoint not found (404 Not Found): ${endpoint}`,
          404,
          'ERR_NOT_FOUND'
        );
      }

      if (!response.ok) {
        let upstreamMessage: string | undefined;
        let rawPreview = '';
        try {
          const rawText = await response.text();
          rawPreview = rawText.slice(0, 500);
          const errorBody = JSON.parse(rawText) as Record<string, unknown>;
          const candidate =
            errorBody?.message ??
            errorBody?.Message ??
            errorBody?.error ??
            errorBody?.title ??
            errorBody?.detail;
          if (typeof candidate === 'string' && candidate.trim()) {
            upstreamMessage = candidate.trim().slice(0, 300);
          }
        } catch {
          if (rawPreview.trim()) {
            upstreamMessage = rawPreview.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
          }
        }
        console.error('[HopKidApiClient] Upstream HTTP failure', {
          method,
          endpoint,
          status: response.status,
          durationMs,
          upstreamMessage,
          rawPreview,
        });
        throw new HopKidReportError(
          upstreamMessage
            ? `HopKid service returned HTTP ${response.status}: ${upstreamMessage}`
            : `HopKid service returned HTTP ${response.status}.`,
          response.status >= 500 ? 502 : response.status,
          'ERR_UPSTREAM_HTTP',
          upstreamMessage
        );
      }

      let json: any;
      const responseText = await response.text();
      try {
        json = JSON.parse(responseText);
      } catch (err: any) {
        console.error('[HopKidApiClient] Invalid JSON response', {
          method,
          endpoint,
          status: response.status,
          durationMs,
          rawPreview: responseText.slice(0, 500),
          parseError: err?.message,
        });
        throw new HopKidReportError(
          `Failed to parse HopKid JSON response: ${err?.message || 'Invalid JSON format'}`,
          502,
          'ERR_INVALID_JSON'
        );
      }

      // Check the envelope
      if (typeof json === 'object' && json !== null && !Array.isArray(json)) {
        if (json.success === false) {
          const msg = typeof json.message === 'string' ? json.message.slice(0, 300) : 'HopKid reported an unsuccessful request.';
          console.warn('[HopKidApiClient] Upstream reported success=false', { method, endpoint, durationMs, msg });
          if (/unauthorized/i.test(msg)) {
            throw new HopKidReportError(
              `HopKid API authentication failed: ${msg}`,
              401,
              'ERR_UNAUTHORIZED',
              msg
            );
          }
          throw new HopKidReportError(
            `HopKid reported failure: ${msg}`,
            400,
            'ERR_UPSTREAM_FAILURE',
            msg
          );
        }
        if (json.success !== true || !Object.prototype.hasOwnProperty.call(json, 'data')) {
          console.error('[HopKidApiClient] Unexpected response envelope', {
            method,
            endpoint,
            durationMs,
            keys: Object.keys(json),
          });
          throw new HopKidReportError('HopKid response did not match the expected success/data envelope.', 502, 'ERR_INVALID_ENVELOPE');
        }
        return json as HopKidEnvelope<T>;
      }

      console.error('[HopKidApiClient] Unexpected non-object response', { method, endpoint, durationMs, type: typeof json });
      throw new HopKidReportError('HopKid returned an unexpected response format.', 502, 'ERR_INVALID_ENVELOPE');
    } catch (error: any) {
      if (error instanceof HopKidReportError) {
        throw error;
      }

      if (error?.name === 'AbortError' || controller.signal.aborted) {
        console.error(`[HopKidApiClient] Request timeout for ${endpoint} after ${effectiveTimeoutMs}ms`);
        throw new HopKidReportError(
          `HopKid API request timed out after ${Math.round(effectiveTimeoutMs / 1000)} seconds. Please narrow your date range or filter criteria.`,
          504,
          'ERR_TIMEOUT'
        );
      }

      console.error('[HopKidApiClient] Network failure', { method, endpoint, errorName: error?.name || 'Error' });
      throw new HopKidReportError(
        `Failed to communicate with HopKid API: ${error?.message || 'Network connection failed'}`,
        502,
        'ERR_NETWORK'
      );
    } finally {
      clearTimeout(timeoutTimer);
    }
  }
}

export const hopkidApiClient = new HopKidApiClient();

