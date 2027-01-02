import cookie from '@fastify/cookie';
import etag from '@fastify/etag';
import helmet from '@fastify/helmet';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';
import underPressure from '@fastify/under-pressure';
import Fastify, { type FastifyServerOptions } from 'fastify';
import { jsonSchemaTransform, serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { adminRoutes } from './modules/admin/routes.js';
import { authRoutes } from './modules/auth/routes.js';
import { bookingRoutes } from './modules/bookings/routes.js';
import { catalogueRoutes, pictureRoutes } from './modules/catalogue/routes.js';
import { holdRoutes } from './modules/holds/routes.js';
import { webhookRoutes } from './modules/payments/routes.js';
import { showtimeRoutes } from './modules/showtimes/routes.js';
import { config } from './shared/config/config.js';
import { prisma } from './shared/db/prisma.js';
import { registerErrorHandling } from './shared/http/error-handler.js';
import { redis, redisStarted } from './shared/redis/redis.js';

const production = config.NODE_ENV === 'production';

export const loggerOptions = {
  level: config.LOG_LEVEL,
  redact: ['req.headers.authorization', 'req.headers.cookie'],
  ...(config.NODE_ENV === 'development' && {
    transport: { target: 'pino-pretty', options: { ignore: 'pid,hostname', translateTime: 'HH:MM:ss' } },
  }),
} satisfies FastifyServerOptions['logger'];

export async function buildApp() {
  await redisStarted();
  const app = Fastify({
    logger: loggerOptions,
    trustProxy: config.TRUST_PROXY || false,
    bodyLimit: 16 * 1024,
    requestTimeout: 15_000,
    // Longer than the proxy keeps idle connections, so it never picks one we just closed.
    keepAliveTimeout: 75_000,
  });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('user', null);
  registerErrorHandling(app);

  await app.register(helmet, { contentSecurityPolicy: production });
  await app.register(cookie);
  await app.register(etag);
  // Under overload, answer some requests with 503 instead of making all of them slow.
  await app.register(underPressure, { maxEventLoopDelay: 1_000, retryAfter: 5 });

  if (!production) {
    await app.register(swagger, {
      openapi: {
        info: { title: 'Cinema Booking API', version: '1.0.0' },
        components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
      },
      transform: jsonSchemaTransform,
    });
    await app.register(swaggerUi, { routePrefix: '/docs' });
  }

  // /health: the process is up. /ready: it can also do its work.
  app.get('/health', { logLevel: 'silent' }, async () => ({ status: 'ok' }));
  app.get('/ready', { logLevel: 'silent' }, async (_request, reply) => {
    const [database, cache] = await Promise.allSettled([prisma.$queryRaw`SELECT 1`, redis.ping()]);
    const ok = database.status === 'fulfilled' && cache.status === 'fulfilled';
    return reply.code(ok ? 200 : 503).send({ database: database.status === 'fulfilled', redis: cache.status === 'fulfilled' });
  });

  for (const routes of [authRoutes, catalogueRoutes, showtimeRoutes, holdRoutes, bookingRoutes, webhookRoutes, adminRoutes]) {
    await app.register(routes, { prefix: '/api/v1' });
  }
  await app.register(pictureRoutes);
  return app;
}
