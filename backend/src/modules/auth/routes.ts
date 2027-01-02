import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { config } from '../../shared/config/config.js';
import { ErrorSchema } from '../../shared/http/schemas.js';
import { rateLimit } from '../../shared/rate-limit/rate-limit.js';
import { ForgotBody, LoginBody, RegisterBody, ResetBody, SessionSchema } from './schema.js';
import * as auth from './service.js';

const COOKIE = 'refresh_token';
// Scripts cannot read the refresh token, and other sites cannot make the browser send it.
const cookieOptions = {
  path: '/api/v1/auth',
  httpOnly: true,
  sameSite: 'strict',
  secure: config.PUBLIC_URL.startsWith('https:'),
} as const;

const credentialLimit = rateLimit({ name: 'credentials', burst: 5, perMinute: 5, ifDown: 'block' });

export const authRoutes: FastifyPluginAsyncZod = async (app) => {
  const start = (reply: FastifyReply, { refreshToken, session }: Awaited<ReturnType<typeof auth.login>>) => {
    reply.setCookie(COOKIE, refreshToken, { ...cookieOptions, maxAge: auth.REFRESH_DAYS * 24 * 60 * 60 });
    reply.header('Cache-Control', 'no-store');
    return session;
  };
  const tags = ['auth'];

  app.post('/auth/register', {
    schema: { tags, body: RegisterBody, response: { 201: SessionSchema, 409: ErrorSchema } },
    preHandler: credentialLimit,
  }, async (request, reply) => {
    const result = await auth.register(request.body.email, request.body.password);
    return reply.code(201).send(start(reply, result));
  });

  app.post('/auth/login', {
    schema: { tags, body: LoginBody, response: { 200: SessionSchema, 401: ErrorSchema } },
    preHandler: credentialLimit,
  }, async (request, reply) => start(reply, await auth.login(request.body.email, request.body.password)));

  app.post('/auth/refresh', {
    schema: { tags, response: { 200: SessionSchema, 401: ErrorSchema } },
    preHandler: rateLimit({ name: 'refresh', burst: 30, perMinute: 30, ifDown: 'allow' }),
  }, async (request, reply) => start(reply, await auth.refresh(request.cookies[COOKIE])));

  app.post('/auth/logout', { schema: { tags, response: { 204: z.null() } } }, async (request, reply) => {
    await auth.logout(request.cookies[COOKIE]);
    return reply.clearCookie(COOKIE, cookieOptions).code(204).send(null);
  });

  app.post('/auth/forgot-password', {
    schema: { tags, body: ForgotBody, response: { 202: z.null() } },
    preHandler: credentialLimit,
  }, async (request, reply) => {
    await auth.requestPasswordReset(request.body.email);
    return reply.code(202).send(null);
  });

  app.post('/auth/reset-password', {
    schema: { tags, body: ResetBody, response: { 204: z.null(), 410: ErrorSchema } },
    preHandler: credentialLimit,
  }, async (request, reply) => {
    await auth.resetPassword(request.body.token, request.body.password);
    return reply.code(204).send(null);
  });
};
