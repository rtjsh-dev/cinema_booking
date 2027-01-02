import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { currentUserId, requireUser } from '../../shared/http/auth.js';
import { bearer, ErrorSchema, IdempotencyHeaders, IdParams } from '../../shared/http/schemas.js';
import { rateLimit } from '../../shared/rate-limit/rate-limit.js';
import { BookingSchema, PaymentMethod } from './schema.js';
import * as bookings from './service.js';

export const bookingRoutes: FastifyPluginAsyncZod = async (app) => {
  const common = { tags: ['bookings'], security: bearer };
  const purchaseLimit = rateLimit({ name: 'purchase', burst: 6, perMinute: 12, ifDown: 'block' });
  app.addHook('onRequest', requireUser);
  app.addHook('onSend', async (_request, reply) => void reply.header('Cache-Control', 'no-store'));

  app.post('/bookings', {
    schema: {
      ...common,
      headers: IdempotencyHeaders,
      body: z.object({ holdId: z.uuid() }),
      response: { 201: z.object({ id: z.string() }), 409: ErrorSchema, 410: ErrorSchema, 422: ErrorSchema },
    },
    preHandler: purchaseLimit,
  }, async (request, reply) =>
    reply.code(201).send(
      await bookings.createBooking(currentUserId(request), request.body.holdId, request.headers['idempotency-key']),
    ));

  app.get('/bookings', { schema: { ...common, response: { 200: z.array(BookingSchema) } } }, async (request) =>
    bookings.listBookings(currentUserId(request)));

  app.get('/bookings/:id', {
    schema: { ...common, params: IdParams, response: { 200: BookingSchema, 404: ErrorSchema } },
  }, async (request) => bookings.getBooking(currentUserId(request), request.params.id));

  app.post('/bookings/:id/pay', {
    schema: {
      ...common,
      params: IdParams,
      headers: IdempotencyHeaders,
      body: z.object({ method: PaymentMethod }),
      response: { 202: z.null(), 404: ErrorSchema, 409: ErrorSchema, 422: ErrorSchema },
    },
    preHandler: purchaseLimit,
  }, async (request, reply) => {
    await bookings.payBooking(
      currentUserId(request), request.params.id, request.body.method, request.headers['idempotency-key'],
    );
    return reply.code(202).send(null);
  });

  app.post('/bookings/:id/cancel', {
    schema: { ...common, params: IdParams, response: { 204: z.null(), 404: ErrorSchema, 409: ErrorSchema } },
  }, async (request, reply) => {
    await bookings.cancelBooking(currentUserId(request), request.params.id);
    return reply.code(204).send(null);
  });
};
