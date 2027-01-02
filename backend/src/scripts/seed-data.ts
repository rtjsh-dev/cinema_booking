const image = (kind: 'posters' | 'stills', slug: string) => `/${kind}/${slug}.webp`;

const film = <T extends { slug: string }>(details: T) => ({
  ...details, posterUrl: image('posters', details.slug), stillUrl: image('stills', details.slug),
});

/** releaseInDays is relative to the day the seed runs. Above zero means "coming soon". */
export const FILMS = [
  film({
    slug: 'the-last-lighthouse', title: 'The Last Lighthouse', releaseInDays: -10, certificate: '12', runtimeMin: 118,
    tagline: 'Someone has to keep the light.', director: 'Ines Halloran', cast: ['Tomas Weir', 'Adaeze Bright', 'Pell Osgood'],
    genres: ['Drama', 'Mystery'],
    synopsis: 'On the night the automatic lamp fails, a retired keeper rows back to the rock he swore he had left for good, and finds the light already burning.',
    theme: { bg: '#0f4c5c', ink: '#f6efdc', accent: '#ffc857' },
  }),
  film({
    slug: 'the-tin-tiger', title: 'The Tin Tiger', releaseInDays: -5, certificate: 'U', runtimeMin: 94,
    tagline: 'Wind him up. Hold on tight.', director: 'Marguerite Oyelaran', cast: ['Bea Lindqvist', 'Samir Dutt', 'Old Crane'],
    genres: ['Animation', 'Family'],
    synopsis: 'A clockwork tiger escapes from a toymaker’s window and has one full winding to find the girl who drew him.',
    theme: { bg: '#f2762e', ink: '#1f1108', accent: '#fff1d0' },
  }),
  film({
    slug: 'orbit-of-two', title: 'Orbit of Two', releaseInDays: -17, certificate: '12', runtimeMin: 131,
    tagline: 'Eleven minutes a year.', director: 'Kaito Brandt', cast: ['Lena Voss', 'Idris Calder'],
    genres: ['Science fiction', 'Romance'],
    synopsis: 'Two astronauts on opposite orbits can speak for eleven minutes every year. They have nineteen years of fuel.',
    theme: { bg: '#cdb4ff', ink: '#1f1147', accent: '#ff5d73' },
  }),
  film({
    slug: 'nine-floors-down', title: 'Nine Floors Down', releaseInDays: -3, certificate: '18', runtimeMin: 102,
    tagline: 'The building only has eight.', director: 'Rory Vance', cast: ['Mina Farrow-Cole', 'Dele Thorne', 'Hugh Askew'],
    genres: ['Horror', 'Thriller'],
    synopsis: 'A night-shift lift engineer answers a call from a floor that was never built.',
    theme: { bg: '#b3121d', ink: '#fff0e8', accent: '#ffd9c7' },
  }),
  film({
    slug: 'monsoon-road', title: 'Monsoon Road', releaseInDays: -24, certificate: 'PG', runtimeMin: 125,
    tagline: 'Four strangers. One working wiper.', director: 'Anjali Thorat', cast: ['Farida Lall', 'Joss Penrose', 'Nikhil Amar'],
    genres: ['Comedy', 'Drama'],
    synopsis: 'When the last bus over the pass breaks down in the rains, its driver, a bride, a cellist and a man with a goat must get it to the coast.',
    theme: { bg: '#ffd23f', ink: '#1c2b4a', accent: '#d7263d' },
  }),
  film({
    slug: 'a-quiet-frequency', title: 'A Quiet Frequency', releaseInDays: -12, certificate: '15', runtimeMin: 109,
    tagline: 'Do not answer it twice.', director: 'Sol Abernathy', cast: ['Greta Hallam', 'Owen Achebe'],
    genres: ['Mystery', 'Thriller'],
    synopsis: 'A radio archivist finds a broadcast that repeats her own voice, reading out tomorrow’s news.',
    theme: { bg: '#1c3d2e', ink: '#e9f5d8', accent: '#a6e35f' },
  }),
  film({
    slug: 'saltwater-kings', title: 'Saltwater Kings', releaseInDays: 12, certificate: '15', runtimeMin: 122,
    tagline: 'The tide keeps the money.', director: 'Cato Mendes', cast: ['Yusra Khalil', 'Benedikt Roe', 'Ama Sefton'],
    genres: ['Crime', 'Adventure'],
    synopsis: 'Three harbour pilots plan the perfect theft from a ship that can dock for exactly forty minutes.',
    theme: { bg: '#2743d2', ink: '#ffffff', accent: '#ff9f6b' },
  }),
  film({
    slug: 'glasshouse', title: 'Glasshouse', releaseInDays: 19, certificate: 'PG', runtimeMin: 97,
    tagline: 'Everything grows back.', director: 'Wren Okafor', cast: ['Delphine Marsh', 'Teo Lindgren'],
    genres: ['Drama'],
    synopsis: 'Two sisters inherit a ruined botanical garden, a list of missing plants, and each other.',
    theme: { bg: '#f7b7c5', ink: '#3b0f2b', accent: '#0d7a55' },
  }),
];

interface ScreenPlan {
  name: string;
  format: string;
  /** Seats per row from the front. */
  rows: number[];
  /** Seats between the aisles, the same in every row so the aisles run straight. */
  middle: number;
  premiumRows: number;
}

const grand: ScreenPlan = { name: 'Screen 1', format: 'Laser', rows: [12, 14, 16, 16, 18, 18, 18, 18, 16, 16], middle: 10, premiumRows: 2 };
const middle: ScreenPlan = { name: 'Screen 2', format: '2D', rows: [10, 12, 12, 14, 14, 14, 12, 12], middle: 6, premiumRows: 2 };
const snug: ScreenPlan = { name: 'Screen 3', format: '2D', rows: [8, 8, 10, 10, 10, 8], middle: 4, premiumRows: 1 };

export const CINEMAS = [
  { slug: 'ticketreel-harbourside', name: 'TicketReel Harbourside', city: 'Harbourside', address: '4 Quay Street', screens: [grand, middle, snug] },
  { slug: 'ticketreel-old-town', name: 'TicketReel Old Town', city: 'Old Town', address: '118 Mercer Lane', screens: [middle, snug] },
  { slug: 'ticketreel-northgate', name: 'TicketReel Northgate', city: 'Northgate', address: 'Northgate Centre, level 3', screens: [grand, middle] },
];

/** Seat positions in half-seat steps, centred on zero, with an aisle on each side of the middle block. */
export function seatsOf({ rows, middle, premiumRows }: ScreenPlan) {
  const AISLE = 2;
  return rows.flatMap((count, rowIndex) => {
    const premium = rowIndex >= rows.length - premiumRows;
    const left = -(count + AISLE);
    const side = (count - middle) / 2;
    return Array.from({ length: count }, (_, index) => ({
      rowLabel: String.fromCharCode(65 + rowIndex),
      seatNumber: index + 1,
      x: left + index * 2 + (index >= side ? AISLE : 0) + (index >= count - side ? AISLE : 0),
      y: rowIndex + (premium ? 1 : 0),
      category: premium ? ('premium' as const) : ('standard' as const),
    }));
  });
}
