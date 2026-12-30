import { describe, expect, it } from 'vitest';
import { buildErrorEnvelope } from '../../utils/errors.js';
import { resolveDatabaseUrl } from '../../db/client.js';

describe('API pure helpers', () => {
  it('formats standard error envelopes with and without details', () => {
    expect(buildErrorEnvelope('NOT_FOUND', 'Resource missing')).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Resource missing',
      },
    });

    expect(
      buildErrorEnvelope('VALIDATION_ERROR', 'Invalid payload', [
        { path: 'fatigueLevel', message: 'Must be <= 10' },
      ]),
    ).toEqual({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Invalid payload',
        details: [{ path: 'fatigueLevel', message: 'Must be <= 10' }],
      },
    });
  });

  it('resolves DATABASE_URL directly or from discrete POSTGRES_* variables', () => {
    expect(
      resolveDatabaseUrl({
        DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/fatigue_manager_test',
      }),
    ).toBe('postgresql://u:p@127.0.0.1:5433/fatigue_manager_test');

    expect(
      resolveDatabaseUrl({
        POSTGRES_HOST: 'localhost',
        POSTGRES_PORT: '5433',
        POSTGRES_USER: 'fatigue_app',
        POSTGRES_PASSWORD: 'secret',
        POSTGRES_DB: 'fatigue_manager_test',
      }),
    ).toBe('postgresql://fatigue_app:secret@localhost:5433/fatigue_manager_test');
  });
});
