import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../../shared/config/config.js';

const TOLERANCE_SECONDS = 300;

const mac = (timestamp: string, rawBody: string) =>
  createHmac('sha256', config.WEBHOOK_SECRET).update(`${timestamp}.${rawBody}`).digest();

/** Header format: "t=<unix seconds>,v1=<hex HMAC of timestamp.body>" */
export function sign(rawBody: string, now = Date.now()) {
  const timestamp = String(Math.floor(now / 1000));
  return `t=${timestamp},v1=${mac(timestamp, rawBody).toString('hex')}`;
}

export function isValidSignature(header: string | undefined, rawBody: string) {
  const [, timestamp, signature] = header?.match(/^t=(\d+),v1=([0-9a-f]{64})$/) ?? [];
  if (!timestamp || !signature) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) return false;
  return timingSafeEqual(Buffer.from(signature, 'hex'), mac(timestamp, rawBody));
}
