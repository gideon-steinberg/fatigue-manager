import type { FastifyPluginAsync } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import {
  ApiErrorEnvelopeSchema,
  ExportCsvQuerySchema,
  ExportDateRangeQuerySchema,
  ExportJsonSnapshotSchema,
  getNzTimeParts,
} from '@fatigue/shared';
import type { DbClient } from '../db/client.js';
import { buildCsvExport } from '../services/exportCsv.js';
import { buildJsonExport } from '../services/exportJson.js';

export interface ExportRouteOptions {
  db: DbClient['db'];
}

function formatNzFilenameTimestamp(date: Date = new Date()): string {
  const p = getNzTimeParts(date);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${String(p.year).padStart(4, '0')}${pad2(p.month)}${pad2(p.day)}-${pad2(p.hour)}${pad2(p.minute)}${pad2(p.second)}`;
}

export const exportRoutes: FastifyPluginAsync<ExportRouteOptions> = async (app, opts) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/api/v1/export/json',
    {
      schema: {
        summary: 'One-way structured JSON export of personal settings, templates, and logs',
        tags: ['Export'],
        querystring: ExportDateRangeQuerySchema,
        response: {
          200: ExportJsonSnapshotSchema,
          400: ApiErrorEnvelopeSchema,
        },
      },
    },
    async (request, reply) => {
      const snapshot = await buildJsonExport(opts.db, request.query);
      const filename = `fatigue-manager-export-${formatNzFilenameTimestamp()}.json`;
      reply
        .type('application/json; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${filename}"`);
      return snapshot;
    },
  );

  typedApp.get(
    '/api/v1/export/csv',
    {
      schema: {
        summary: 'One-way RFC 4180 CSV export for a selected dataset',
        description:
          'Returns text/csv; charset=utf-8 with Content-Disposition: attachment for the requested dataset.',
        tags: ['Export'],
        querystring: ExportCsvQuerySchema,
      },
    },
    async (request, reply) => {
      const { dataset, from, to } = request.query;
      const csv = await buildCsvExport(opts.db, dataset, { from, to });
      const filename = `fatigue-manager-${dataset}-${formatNzFilenameTimestamp()}.csv`;
      return reply
        .type('text/csv; charset=utf-8')
        .header('Content-Disposition', `attachment; filename="${filename}"`)
        .send(csv);
    },
  );
};
