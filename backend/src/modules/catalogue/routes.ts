import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { LocalDate, sendCached } from '../../shared/http/schemas.js';
import { publicReadLimit } from '../../shared/rate-limit/rate-limit.js';
import { CinemaSchema, FilmSchema, ListingSchema } from './schema.js';
import { readPicture, SIZES } from './pictures.js';
import * as catalogue from './service.js';

export const catalogueRoutes: FastifyPluginAsyncZod = async (app) => {
  const tags = ['catalogue'];
  app.addHook('preHandler', publicReadLimit);

  app.get('/films', { schema: { tags, response: { 200: z.array(FilmSchema) } } }, async (_request, reply) =>
    sendCached(reply, await catalogue.films(), catalogue.FILMS_TTL));

  app.get('/cinemas', { schema: { tags, response: { 200: z.array(CinemaSchema) } } }, async (_request, reply) =>
    sendCached(reply, await catalogue.cinemas(), catalogue.FILMS_TTL));

  app.get('/showtimes', {
    schema: { tags, querystring: z.object({ date: LocalDate }), response: { 200: z.array(ListingSchema) } },
  }, async (request, reply) => sendCached(reply, await catalogue.listings(request.query.date), catalogue.LISTINGS_TTL));
};

/** TMDB's pictures of our films, from our own copy. A name always means the same picture, so browsers can keep it. */
export const pictureRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/tmdb/:size/:file', {
    logLevel: 'warn', // a page has dozens
    schema: { hide: true, params: z.object({ size: z.enum(SIZES), file: z.string().regex(/^[\w-]+\.(jpg|png)$/) }) },
  }, async (request, reply) => {
    const { size, file } = request.params;
    const picture = await readPicture(size, file);
    return reply.header('Cache-Control', 'public, max-age=31536000, immutable').type(file.endsWith('.png') ? 'image/png' : 'image/jpeg').send(picture);
  });
};
