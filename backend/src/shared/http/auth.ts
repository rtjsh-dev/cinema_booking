import type { FastifyRequest } from 'fastify';
import { jwtVerify, SignJWT } from 'jose';
import type { Role } from '../../generated/prisma/client.js';
import { config } from '../config/config.js';
import { forbidden, unauthorized } from '../errors/errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    user: { id: string; role: Role } | null;
  }
}

const secret = new TextEncoder().encode(config.JWT_SECRET);
const ISSUER = 'cinema-api';

export const signAccessToken = (user: { id: string; role: Role }) =>
  new SignJWT({ role: user.role })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(secret);

export async function requireUser(request: FastifyRequest) {
  const token = request.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!token) throw unauthorized();
  try {
    const { payload } = await jwtVerify(token, secret, { issuer: ISSUER, algorithms: ['HS256'] });
    request.user = { id: payload.sub!, role: payload.role as Role };
  } catch {
    throw unauthorized();
  }
}

export async function requireAdmin(request: FastifyRequest) {
  await requireUser(request);
  if (request.user?.role !== 'admin') throw forbidden();
}

export function currentUserId(request: FastifyRequest) {
  if (!request.user) throw unauthorized();
  return request.user.id;
}
