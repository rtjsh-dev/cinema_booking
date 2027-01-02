import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAdmin } from '../../shared/http/auth.js';
import { bearer, ErrorSchema, IdParams, LocalDate } from '../../shared/http/schemas.js';
import * as admin from './service.js';

const price = z.number().int().min(0).max(100_000);

const SalesRow = z.object({
  id: z.string(), startsAt: z.iso.datetime(), film: z.string(), cinema: z.string(), screen: z.string(),
  timezone: z.string(), format: z.string(), seatsTotal: z.number(), seatsSold: z.number(), seatsReserved: z.number(),
  revenueCents: z.number(),
});

export const adminRoutes: FastifyPluginAsyncZod = async (app) => {
  const common = { tags: ['admin'], security: bearer };
  app.addHook('onRequest', requireAdmin);
  app.addHook('onSend', async (_request, reply) => void reply.header('Cache-Control', 'no-store'));

  app.get('/admin/sales', {
    schema: { ...common, querystring: z.object({ date: LocalDate }), response: { 200: z.array(SalesRow) } },
  }, async (request) => admin.sales(request.query.date));

  app.get('/admin/screens', {
    schema: { ...common, response: { 200: z.array(z.object({ id: z.string(), name: z.string() })) } },
  }, async () => admin.screens());

  app.post('/admin/showtimes', {
    schema: {
      ...common,
      body: z.object({
        filmId: z.uuid(),
        screenId: z.uuid(),
        localStart: z.iso.datetime({ local: true, offset: false, precision: -1 }),
        format: z.string().trim().min(1).max(20),
        standardCents: price,
        premiumCents: price,
      }),
      response: { 201: z.object({ id: z.string() }), 404: ErrorSchema, 409: ErrorSchema },
    },
  }, async (request, reply) => reply.code(201).send(await admin.addShowtime(request.body)));

  app.delete('/admin/showtimes/:id', {
    schema: { ...common, params: IdParams, response: { 204: z.null(), 404: ErrorSchema, 409: ErrorSchema } },
  }, async (request, reply) => {
    await admin.removeShowtime(request.params.id);
    return reply.code(204).send(null);
  });
};
