/** The same picture in a small and a large size. TMDB names the sizes in the path, our own files in the name. */
export function sourcesOf(url: string, small: number, large: number, tmdbSmall: number) {
  const tmdb = /^\/tmdb\/w(\d+)(\/.+)$/.exec(url)
  return tmdb
    ? `/tmdb/w${tmdbSmall}${tmdb[2]} ${tmdbSmall}w, ${url} ${tmdb[1]}w`
    : `${url.replace(/\.webp$/, `-${small}.webp`)} ${small}w, ${url} ${large}w`
}

/** The smallest version of a still, about 15 KB from TMDB. Enough for a blur, or until the real one is there. */
export const tinyOf = (url: string) => url.replace(/^\/tmdb\/w\d+/, '/tmdb/w300').replace(/\.webp$/, '-800.webp')
