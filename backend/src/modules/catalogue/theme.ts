import sharp from 'sharp';

type Rgb = [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

const luminance = (colour: Rgb) => {
  const [r, g, b] = colour.map((value) => {
    const part = value / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** The WCAG contrast ratio, from 1 to 21. */
export function contrast(one: Rgb, other: Rgb) {
  const [dark, light] = [luminance(one), luminance(other)].sort((a, b) => a - b) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const mix = (from: Rgb, to: Rgb, share: number) =>
  from.map((value, index) => Math.round(value + (to[index]! - value) * share)) as Rgb;
const saturation = (colour: Rgb) => {
  const max = Math.max(...colour);
  return max === 0 ? 0 : (max - Math.min(...colour)) / max;
};
const distance = (one: Rgb, other: Rgb) => Math.hypot(...one.map((value, index) => value - other[index]!));
const hex = (colour: Rgb) => `#${colour.map((value) => value.toString(16).padStart(2, '0')).join('')}`;

/** Picks the site's colours from RGB pixels: a strong one as background, readable text, and a second one as accent. */
export function themeFromPixels(pixels: Uint8Array) {
  const groups = new Map<number, { count: number; sum: Rgb }>();
  for (let i = 0; i + 2 < pixels.length; i += 3) {
    const colour: Rgb = [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!];
    // Similar colours count together: eight steps per channel.
    const key = (colour[0] >> 5) * 64 + (colour[1] >> 5) * 8 + (colour[2] >> 5);
    const group = groups.get(key) ?? { count: 0, sum: [0, 0, 0] };
    group.count++;
    colour.forEach((value, channel) => (group.sum[channel]! += value));
    groups.set(key, group);
  }
  const ranked = [...groups.values()]
    .map(({ count, sum }) => {
      const colour = sum.map((value) => Math.round(value / count)) as Rgb;
      // Posters are mostly black. Vivid colours make the film recognisable, so they weigh more.
      const vivid = saturation(colour) * (Math.max(...colour) / 255);
      return { colour, score: count * (0.01 + vivid ** 2) };
    })
    .sort((a, b) => b.score - a.score)
    .map(({ colour }) => colour);

  let bg = ranked[0] ?? BLACK;
  const lightText = contrast(bg, WHITE) >= contrast(bg, BLACK);
  const [text, away] = lightText ? [WHITE, BLACK] : [BLACK, WHITE];
  let ink = mix(bg, text, 0.92);
  while (contrast(bg, ink) < 7) {
    bg = mix(bg, away, 0.1);
    ink = mix(bg, text, 0.92);
  }
  const accent = ranked.find((colour) => distance(colour, bg) > 90 && contrast(colour, bg) >= 3) ?? ink;
  return { bg: hex(bg), ink: hex(ink), accent: hex(accent) };
}

export async function themeOf(image: Buffer) {
  const pixels = await sharp(image).resize(60, 90, { fit: 'fill' }).toColourspace('srgb').removeAlpha().raw().toBuffer();
  return themeFromPixels(pixels);
}
