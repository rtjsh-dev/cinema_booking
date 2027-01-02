import type { FastifyReply } from 'fastify';
import { z } from 'zod';

export const ErrorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });
export const IdParams = z.object({ id: z.uuid() });
export const IdempotencyHeaders = z.object({ 'idempotency-key': z.uuid() });
export const LocalDate = z.iso.date();
export const bearer = [{ bearerAuth: [] }];

/** Sends JSON text from the cache as is, with headers that let browsers and CDNs reuse it. */
export function sendCached(reply: FastifyReply, json: string, maxAgeSeconds: number) {
  return reply
    .header('Cache-Control', `public, max-age=${maxAgeSeconds}, stale-while-revalidate=${maxAgeSeconds * 5}`)
    .type('application/json; charset=utf-8')
    .send(json);
}
