import { z } from 'zod';

export const PaymentMethod = z.enum(['test_approve', 'test_decline']);

export const BookingSchema = z.object({
  id: z.string(),
  code: z.string(),
  status: z.enum(['pending', 'confirmed', 'expired', 'cancelled']),
  totalCents: z.number(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  cancellable: z.boolean(),
  showtime: z.object({
    id: z.string(), startsAt: z.iso.datetime(), format: z.string(), screen: z.string(),
    cinema: z.object({ name: z.string(), address: z.string(), city: z.string(), timezone: z.string() }),
  }),
  film: z.object({ slug: z.string(), title: z.string(), certificate: z.string(), runtimeMin: z.number() }),
  seats: z.array(z.object({ label: z.string(), category: z.enum(['standard', 'premium']), priceCents: z.number() })),
  payment: z.enum(['processing', 'succeeded', 'failed', 'refund_pending', 'refunded']).nullable(),
});
