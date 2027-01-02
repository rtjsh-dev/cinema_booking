// Writes .br and .gz next to each text file, so the web server never compresses on the fly.
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const files = await readdir('dist', { recursive: true })
await Promise.all(files.filter((file) => /\.(js|css|html|svg)$/.test(file)).map(async (file) => {
  const content = await readFile(`dist/${file}`)
  await writeFile(`dist/${file}.br`, brotliCompressSync(content, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }))
  await writeFile(`dist/${file}.gz`, gzipSync(content, { level: 9 }))
}))
