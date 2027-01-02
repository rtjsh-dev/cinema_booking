import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { ErrorSchema, IdParams, sendCached } from '../../shared/http/schemas.js';
import { publicReadLimit } from '../../shared/rate-limit/rate-limit.js';
import { LiveSeats } from './live.js';
import { AvailabilitySchema, ShowtimeSchema } from './schema.js';
import * as showtimes from './service.js';

export const showtimeRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['showtimes'];
  const live = new LiveSeats();
  // Open streams would otherwise keep the server from shutting down.
  app.addHook('preClose', async () => live.close());
  app.addHook('preHandler', publicReadLimit);

  app.get('/showtimes/:id', {
    schema: { tags, params: IdParams, response: { 200: ShowtimeSchema, 404: ErrorSchema } },
  }, async (request, reply) => sendCached(reply, await showtimes.showtime(request.params.id), 60));

  app.get('/showtimes/:id/availability', {
    schema: { tags, params: IdParams, response: { 200: AvailabilitySchema } },
  }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    return showtimes.availability(request.params.id);
  });

  app.get('/showtimes/:id/live', {
    schema: { tags, params: IdParams, description: 'Server-sent events: { status: free | held | taken, seatIds }' },
  }, (request, reply) => {
    live.assertRoom();
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    live.add(request.params.id, reply.raw);
  });
};
