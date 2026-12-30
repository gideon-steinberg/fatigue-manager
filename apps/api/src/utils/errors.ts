import type { ApiErrorEnvelope } from '@fatigue/shared';

export interface ErrorDetail {
  path: string;
  message: string;
}

export function buildErrorEnvelope(
  code: string,
  message: string,
  details?: ErrorDetail[],
): ApiErrorEnvelope {
  return {
    error: {
      code,
      message,
      ...(details && details.length > 0 ? { details } : {}),
    },
  };
}
