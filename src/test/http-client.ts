/** Error/success envelope fields every response may carry. */
export interface Envelope {
  status: boolean;
  code?: string;
  message?: string;
  data?: unknown;
  meta?: Record<string, unknown>;
  errors?: Record<string, string[]>;
  requestId?: string;
}

export interface HttpResponse<T = unknown> {
  status: number;
  body: Envelope & { data?: T };
  headers: Headers;
}

export interface RequestOptions {
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
  /**
   * Client IP, sent as X-Forwarded-For. Random per request unless given, so
   * the per-IP throttler only applies when a test pins an IP on purpose.
   */
  ip?: string;
}

export type HttpClient = <T = unknown>(
  method: string,
  path: string,
  options?: RequestOptions,
) => Promise<HttpResponse<T>>;

const randomIp = () =>
  `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 255)).join('.')}`;

/** Minimal fetch wrapper for e2e tests; never throws on HTTP errors. */
export const createHttpClient =
  (baseUrl: string): HttpClient =>
  async <T>(
    method: string,
    path: string,
    { body, token, headers = {}, ip }: RequestOptions = {},
  ): Promise<HttpResponse<T>> => {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        'x-forwarded-for': ip ?? randomIp(),
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(token && { authorization: `Bearer ${token}` }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return {
      status: response.status,
      body: (text ? JSON.parse(text) : {}) as HttpResponse<T>['body'],
      headers: response.headers,
    };
  };
