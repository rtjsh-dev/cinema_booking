import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const page = new URL('posters.html', import.meta.url)
const out = new URL('../public/', import.meta.url)
await mkdir(new URL('icons/', out), { recursive: true })
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH ?? '/usr/bin/brave',
  args: ['--allow-file-access-from-files'],
})

async function render(query, width, height, file) {
  const tab = await browser.newPage({ viewport: { width, height } })
  await tab.goto(`${page}?${query}`)
  await tab.evaluate(() => document.fonts.ready)
  const session = await tab.context().newCDPSession(tab)
  const { data } = await session.send('Page.captureScreenshot', { format: 'webp', quality: 84 })
  await writeFile(new URL(file, out), Buffer.from(data, 'base64'))
  await tab.close()
}

const tab = await browser.newPage()
await tab.goto(String(page))
const slugs = await tab.evaluate(() => window.slugs)
await Promise.all(slugs.flatMap((slug) => [
  render(`film=${slug}`, 800, 1200, `posters/${slug}.webp`),
  render(`film=${slug}`, 400, 600, `posters/${slug}-400.webp`),
  render(`film=${slug}&still`, 1600, 680, `stills/${slug}.webp`),
  render(`film=${slug}&still`, 800, 340, `stills/${slug}-800.webp`),
]))

// Phones cut home screen icons to their own shape, so these fill the square and keep the drawing in the middle.
const favicon = await readFile(new URL('favicon.svg', out), 'utf8')
const icon = favicon.replace(' rx="7"', '').replace(/(<path.*)(<\/svg>)/, '<g transform="translate(2.4 2.4) scale(.85)">$1</g>$2')
for (const size of [180, 192, 512]) {
  const canvas = await browser.newPage({ viewport: { width: size, height: size } })
  await canvas.setContent(`<style>body { margin: 0 } svg { display: block; width: 100vw }</style>${icon}`)
  await canvas.screenshot({ path: fileURLToPath(new URL(`icons/${size}.png`, out)) })
}
await browser.close()
