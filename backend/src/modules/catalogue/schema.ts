import { z } from 'zod';
import { LocalDate } from '../../shared/http/schemas.js';

export const FilmSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  tagline: z.string(),
  synopsis: z.string(),
  director: z.string(),
  cast: z.array(z.string()),
  genres: z.array(z.string()),
  certificate: z.string(),
  runtimeMin: z.number(),
  releaseDate: LocalDate,
  posterUrl: z.string(),
  stillUrl: z.string(),
  /** Shown on the site. The others are only there for tickets that mention them. */
  listed: z.boolean(),
  theme: z.object({ bg: z.string(), ink: z.string(), accent: z.string() }),
});

export const CinemaSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  city: z.string(),
  address: z.string(),
  timezone: z.string(),
});

export const ListingSchema = z.object({
  id: z.string(),
  filmId: z.string(),
  cinemaId: z.string(),
  screen: z.string(),
  format: z.string(),
  startsAt: z.iso.datetime(),
  fromCents: z.number(),
  seatsTotal: z.number(),
  seatsLeft: z.number(),
});
