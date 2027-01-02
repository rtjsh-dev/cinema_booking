import type { Theme } from './types'

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => {
    const part = parseInt(hex.slice(at, at + 2), 16) / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** The card a film's tickets are printed on. A film that is nearly black lends its second colour, so its ticket shows in the dark. */
export function paperOf({ bg, accent }: Theme) {
  const paper = luminance(bg) < 0.03 && luminance(accent) > 0.03 ? accent : bg
  // Of white and black, the one that is easier to read. The better of the two always has enough contrast.
  return { paper, print: luminance(paper) < 0.179 ? '#ffffff' : '#0c0812' }
}
