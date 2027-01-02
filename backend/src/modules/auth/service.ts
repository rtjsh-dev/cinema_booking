import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { User } from '../../generated/prisma/client.js';
import { config } from '../../shared/config/config.js';
import { enqueue } from '../../shared/db/enqueue.js';
import { prisma } from '../../shared/db/prisma.js';
import { AppError, conflict, unauthorized } from '../../shared/errors/errors.js';
import { signAccessToken } from '../../shared/http/auth.js';

export const REFRESH_DAYS = 30;
const DAY = 24 * 60 * 60_000;
const RESET_MINUTES = 30;
/** A rotated token still works this long, for a browser that never received its replacement. */
const ROTATION_GRACE_MS = 10_000;

const newToken = () => randomBytes(32).toString('base64url');
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

// Checked when the email is unknown, so both cases take equally long.
const decoyHash = hash(newToken());

async function issue(user: Pick<User, 'id' | 'email' | 'role'>, familyId: string = randomUUID()) {
  const refreshToken = newToken();
  await prisma.refreshToken.create({
    data: {
      tokenHash: digest(refreshToken),
      familyId,
      userId: user.id,
      expiresAt: new Date(Date.now() + REFRESH_DAYS * DAY),
    },
  });
  return {
    refreshToken,
    session: {
      accessToken: await signAccessToken(user),
      user: { id: user.id, email: user.email, role: user.role },
    },
  };
}

export async function register(email: string, password: string) {
  const passwordHash = await hash(password);
  const { count } = await prisma.user.createMany({ data: [{ email, passwordHash }], skipDuplicates: true });
  if (count === 0) throw conflict('EMAIL_TAKEN', 'An account with this email already exists. Log in instead.');
  return issue(await prisma.user.findUniqueOrThrow({ where: { email } }));
}

export async function login(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  const matches = await verify(user?.passwordHash ?? (await decoyHash), password);
  if (!user || !matches) throw unauthorized('That email and password do not match.');
  return issue(user);
}

export async function refresh(token: string | undefined) {
  if (!token) throw unauthorized();
  const tokenHash = digest(token);
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash }, include: { user: true } });
  if (!stored || stored.expiresAt <= new Date()) throw unauthorized();
  if (stored.rotatedAt && Date.now() - stored.rotatedAt.getTime() > ROTATION_GRACE_MS) {
    // An old token came back, so someone may have copied it. End the whole login.
    await prisma.refreshToken.deleteMany({ where: { familyId: stored.familyId } });
    throw unauthorized();
  }
  await prisma.refreshToken.updateMany({ where: { tokenHash, rotatedAt: null }, data: { rotatedAt: new Date() } });
  return issue(stored.user, stored.familyId);
}

export async function logout(token: string | undefined) {
  if (!token) return;
  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: digest(token) } });
  if (stored) await prisma.refreshToken.deleteMany({ where: { familyId: stored.familyId } });
}

/** Answers the same whether or not the account exists. */
export async function requestPasswordReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (!user) return;
  const token = newToken();
  await prisma.$transaction(async (tx) => {
    await tx.passwordReset.deleteMany({ where: { userId: user.id } });
    await tx.passwordReset.create({
      data: { tokenHash: digest(token), userId: user.id, expiresAt: new Date(Date.now() + RESET_MINUTES * 60_000) },
    });
    const link = `${config.PUBLIC_URL}/reset-password#${token}`;
    await enqueue(tx, 'email.password_reset', { to: email, link, minutes: RESET_MINUTES });
  });
}

export async function resetPassword(token: string, password: string) {
  const passwordHash = await hash(password);
  await prisma.$transaction(async (tx) => {
    // Deleting first makes the link single use, even for two requests at once.
    const [used] = await tx.$queryRaw<{ user_id: string }[]>`
      DELETE FROM password_resets WHERE token_hash = ${digest(token)} AND expires_at > now() RETURNING user_id`;
    if (!used) throw new AppError(410, 'RESET_EXPIRED', 'This reset link has expired or was already used. Request a new one.');
    await tx.user.update({ where: { id: used.user_id }, data: { passwordHash } });
    await tx.refreshToken.deleteMany({ where: { userId: used.user_id } });
  });
}
