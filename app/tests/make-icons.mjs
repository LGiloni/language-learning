// Render public/icon.svg to the PNG icons the phone needs. Usage: node tests/make-icons.mjs
import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
const svg = readFileSync('public/icon.svg', 'utf8')
const b = await chromium.launch({ channel: 'msedge' })
for (const size of [192, 512]) {
  const p = await b.newPage({ viewport: { width: size, height: size } })
  await p.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`)
  await p.screenshot({ path: `public/icon-${size}.png` })
}
await b.close()
