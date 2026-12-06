export interface PaginationMeta {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPrevPage: boolean;
}

/** Envelope for every 2xx response. */
export interface SuccessResponse<T = unknown> {
  status: true;
  message?: string;
  data?: T;
  meta?: PaginationMeta;
}

/** Envelope for every 4xx/5xx response (except the health check's 503). */
export interface ErrorResponse {
  status: false;
  /**
   * Stable identifier to branch on: an ErrorCode (e.g. `OTP_INVALID`) or,
   * when none was given, the HTTP status name (e.g. `NOT_FOUND`).
   */
  code: string;
  message: string;
  errors?: Record<string, string[]>;
  requestId?: string;
}
