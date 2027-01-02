import { setTimeout as sleep } from 'node:timers/promises';
import { config } from '../../shared/config/config.js';
import { sign } from './signature.js';

export type ProviderEventType = 'payment.succeeded' | 'payment.failed' | 'refund.succeeded';

/** Replace this object to connect a real provider. Results always arrive through the webhook. */
export interface PaymentProvider {
  charge(input: { ref: string; amountCents: number; method: string }): Promise<void>;
  refund(input: { ref: string; amountCents: number }): Promise<void>;
}

async function deliver(type: ProviderEventType, ref: string, amountCents: number) {
  // The same event keeps the same id, so a repeated delivery is recognised.
  const body = JSON.stringify({ id: `evt_${type}_${ref}`, type, ref, amountCents });
  const response = await fetch(config.WEBHOOK_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Signature': sign(body) },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`webhook answered ${response.status}`);
}

/** Moves no money: approves or declines depending on the chosen test method. */
export const mockProvider: PaymentProvider = {
  async charge({ ref, amountCents, method }) {
    await sleep(1_200);
    await deliver(method === 'test_approve' ? 'payment.succeeded' : 'payment.failed', ref, amountCents);
  },
  refund: ({ ref, amountCents }) => deliver('refund.succeeded', ref, amountCents),
};
