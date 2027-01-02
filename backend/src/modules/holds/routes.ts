import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUserId, requireUser } from '../../shared/http/auth.js';
import { bearer, ErrorSchema, IdParams } from '../../shared/http/schemas.js';
import { rateLimit } from '../../shared/rate-limit/rate-limit.js';
import * as holds from './service.js';

const HoldSchema = z.object({ holdId: z.string(), seatIds: z.array(z.string()), expiresAt: z.iso.datetime() });

export const holdRoutes: FastifyPluginAsyncZod = async (app) => {
  const common = { tags: ['holds'], security: bearer, params: IdParams };
  app.addHook('onRequest', requireUser);

  app.post('/showtimes/:id/holds', {
    schema: {
      ...common,
      body: z.object({ seatIds: z.array(z.uuid()).min(1).max(holds.MAX_SEATS) }),
      response: { 201: HoldSchema, 404: ErrorSchema, 409: ErrorSchema, 410: ErrorSchema },
    },
    preHandler: rateLimit({ name: 'hold', burst: 8, perMinute: 15, ifDown: 'block' }),
  }, async (request, reply) =>
    reply.code(201).send(await holds.createHold(currentUserId(request), request.params.id, request.body.seatIds)));

  app.get('/showtimes/:id/hold', {
    schema: { ...common, response: { 200: HoldSchema.nullable() } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store').type('application/json');
    return holds.getUserHold(currentUserId(request), request.params.id);
  });

  app.delete('/holds/:id', { schema: { ...common, response: { 204: z.null() } } }, async (request, reply) => {
    await holds.releaseHold(currentUserId(request), request.params.id);
    return reply.code(204).send(null);
  });
};
