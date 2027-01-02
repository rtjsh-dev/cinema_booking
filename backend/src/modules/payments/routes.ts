import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError, unauthorized } from '../../shared/errors/errors.js';
import { ErrorSchema } from '../../shared/http/schemas.js';
import { handleProviderEvent } from './service.js';
import { isValidSignature } from './signature.js';

const Event = z.object({
  id: z.string().min(1),
  type: z.enum(['payment.succeeded', 'payment.failed', 'refund.succeeded']),
  ref: z.string(),
  amountCents: z.number().int(),
});

export const webhookRoutes: FastifyPluginAsyncZod = async (app) => {
  // The signature covers the exact bytes, so this route gets the body unparsed.
  app.removeContentTypeParser('application/json');
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => done(null, body));

  app.post('/webhooks/payments', {
    schema: { tags: ['webhooks'], response: { 204: z.null(), 400: ErrorSchema, 401: ErrorSchema } },
  }, async (request, reply) => {
    const raw = typeof request.body === 'string' ? request.body : '';
    const signature = request.headers['x-signature'];
    if (!isValidSignature(typeof signature === 'string' ? signature : undefined, raw)) {
      throw unauthorized('The webhook signature is not valid.');
    }
    const event = Event.safeParse(JSON.parse(raw));
    if (!event.success) throw new AppError(400, 'VALIDATION_ERROR', 'The webhook body is not valid.');
    await handleProviderEvent(event.data);
    return reply.code(204).send(null);
  });
};
