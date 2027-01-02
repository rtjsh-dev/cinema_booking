import type { FastifyError, FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { AppError } from '../errors/errors.js';

const body = (code: string, message: string) => ({ error: { code, message } });

export function registerErrorHandling(app: FastifyInstance) {
  app.setNotFoundHandler((_request, reply) => reply.code(404).send(body('NOT_FOUND', 'There is nothing at this address.')));

  app.setErrorHandler((error: FastifyError | AppError, request, reply) => {
    if (error instanceof AppError) {
      if (error.retryAfterSeconds) reply.header('Retry-After', error.retryAfterSeconds);
      return reply.code(error.statusCode).send(body(error.code, error.message));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const issue = error.validation[0];
      const field = issue?.instancePath.replace(/^\//, '').replaceAll('/', '.');
      return reply.code(400).send(body('VALIDATION_ERROR', [field, issue?.message].filter(Boolean).join(': ')));
    }
    const status = error.statusCode ?? 500;
    if (status < 500) return reply.code(status).send(body('BAD_REQUEST', error.message));
    if (status === 503) return reply.code(503).send(body('UNAVAILABLE', 'The service is busy. Try again in a moment.'));
    request.log.error({ err: error }, 'request failed');
    return reply.code(500).send(body('INTERNAL', 'Something went wrong on our side. Try again in a moment.'));
  });
}
