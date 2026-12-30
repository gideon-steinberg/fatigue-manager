import {
  ApiErrorEnvelopeSchema,
  HealthResponseSchema,
  type ApiErrorEnvelope,
  type HealthResponse,
} from '@fatigue/shared';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: ApiErrorEnvelope['error']['details'];

  constructor(
    status: number,
    code: string,
    message: string,
    details?: ApiErrorEnvelope['error']['details'],
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
  } = {},
): Promise<T> {
  const { method = 'GET', body } = options;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text.length > 0) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const envelope = ApiErrorEnvelopeSchema.safeParse(parsed);
    if (envelope.success) {
      throw new ApiClientError(
        response.status,
        envelope.data.error.code,
        envelope.data.error.message,
        envelope.data.error.details,
      );
    }
    throw new ApiClientError(
      response.status,
      'REQUEST_FAILED',
      `Request failed with status ${response.status}`,
    );
  }

  return parsed as T;
}

export function buildQueryString(params: Record<string, string | boolean | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const str = search.toString();
  return str.length > 0 ? `?${str}` : '';
}

export async function fetchHealth(): Promise<HealthResponse> {
  const data = await apiRequest<unknown>('/api/v1/health');
  return HealthResponseSchema.parse(data);
}
