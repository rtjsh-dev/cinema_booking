import { z } from 'zod';
import { CinemaSchema } from '../catalogue/schema.js';

export const ShowtimeSchema = z.object({
  id: z.string(),
  filmId: z.string(),
  startsAt: z.iso.datetime(),
  format: z.string(),
  screen: z.string(),
  cinema: CinemaSchema,
  seats: z.array(z.object({
    /** showtime_seats.id, the value the holds endpoint expects */
    id: z.string(),
    row: z.string(),
    number: z.number(),
    x: z.number(),
    y: z.number(),
    category: z.enum(['standard', 'premium']),
    priceCents: z.number(),
  })),
});

/** Only the seats that cannot be chosen. Every other seat is free. */
export const AvailabilitySchema = z.object({ taken: z.array(z.string()), held: z.array(z.string()) });
