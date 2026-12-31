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

interface PgErrorShape {
  code?: unknown;
  constraint?: unknown;
  cause?: unknown;
}

export interface PgErrorInfo {
  code?: string;
  constraint?: string;
}

/**
 * Extracts PostgreSQL SQLSTATE code and constraint name from either a raw node-postgres
 * error or a Drizzle-wrapped error (which stores the underlying pg error on `cause`).
 */
export function getPgErrorInfo(err: unknown): PgErrorInfo {
  if (!err || typeof err !== 'object') {
    return {};
  }
  const obj = err as PgErrorShape;
  if (typeof obj.code === 'string') {
    return {
      code: obj.code,
      ...(typeof obj.constraint === 'string' ? { constraint: obj.constraint } : {}),
    };
  }
  if (obj.cause && typeof obj.cause === 'object') {
    return getPgErrorInfo(obj.cause);
  }
  return {};
}

export function isPgUniqueViolation(err: unknown, constraintName?: string): boolean {
  const info = getPgErrorInfo(err);
  if (info.code !== '23505') {
    return false;
  }
  if (constraintName !== undefined) {
    return info.constraint === constraintName;
  }
  return true;
}

export function isPgForeignKeyViolation(err: unknown, constraintName?: string): boolean {
  const info = getPgErrorInfo(err);
  if (info.code !== '23503') {
    return false;
  }
  if (constraintName !== undefined) {
    return info.constraint === constraintName;
  }
  return true;
}

export function isPgCheckViolation(err: unknown, constraintName?: string): boolean {
  const info = getPgErrorInfo(err);
  if (info.code !== '23514') {
    return false;
  }
  if (constraintName !== undefined) {
    return info.constraint === constraintName;
  }
  return true;
}

/** Normalizes optional text values so blank strings are stored as SQL NULL. */
export function normalizeOptionalText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}
