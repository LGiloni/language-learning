// Progress page: numbers against a log made here, the chart by finger, an empty start. Usage: node tests/progress.mjs <shot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.', URL = process.env.APP_URL || 'http://localhost:4173/'
const browser = await chromium.launch({ channel: 'msedge' })
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const txt = async (s) => (await page.textContent(s)).replace(/\s+/g, ' ').trim()

await page.goto(URL); await page.evaluate(() => localStorage.clear()); await page.goto(URL + '#/progress'); await page.reload()
await page.waitForSelector('.pmin')
check((await txt('main')).includes('once you have studied') && await page.locator('.pl').count() === 0, 'nothing studied yet: a friendly empty page')

// day -9: ik, je, het, de (4 words); day -3: dat (1); an answer from before the 30 days does not count as a review
const noon = (d) => { const x = new Date(); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() + d); return x.getTime() }
const today = Date.now() - 60e3, L = (t, key, grade, before, ms = 30000) => ({ t, key, grade, before, ms })
const log = [L(noon(-40), 'ik|nl-en', 1, 2), ...['je', 'het', 'de-article'].map((w, i) => L(noon(-9) + i * 1e5, `${w}|nl-en`, 3, 0)),
  L(noon(-3), 'dat|nl-en', 1, 0), L(noon(-3) + 1e5, 'dat|nl-en', 1, 1), L(noon(-3) + 2e5, 'dat|nl-en', 1, 1),
  ...[3, 3, 3, 1].map((g, i) => L(noon(-2) + i * 1e5, 'je|nl-en', g, 2)), L(noon(-2) + 5e5, 'je|en-nl', 1, 2), L(noon(-2) + 6e5, 'je|en-nl', 4, 2, 90000),
  L(noon(-2) + 7e5, 'geen-idee|nl-en', 1, 1)]
await page.evaluate((log) => localStorage.setItem('dutch.progress.v1', JSON.stringify({ version: 1, cards: {}, days: {}, log, settings: { autoplay: false }, settingsVersion: 3 })), log)
await page.goto(URL + '#/'); await page.reload()
await page.click('.more-link'); await page.waitForSelector('.pl')
check(await txt('[data-test=p-words]') === '5 +1 in the last 7 days', `words started: ${await txt('[data-test=p-words]')}`)
check(await txt('[data-test=p-rem]') === '67% of 6 reviews, goal 95%', `remembered: ${await txt('[data-test=p-rem]')}`)
check((await page.locator('.rem').allTextContents()).join() === 'NL→EN75%,EN→NL50%', 'both sides apart')
const mins = await page.locator('.pmin b').allTextContents()
check(mins.length === 7 && mins[3] === '2' && mins[4] === '4' && mins[6] === '0', `minutes a day: ${mins.join(' ')}`)
check(/^dat .*missed 3×je .*missed 2×$/.test(await txt('[data-test=p-hard]')), `hardest: ${await txt('[data-test=p-hard]')}`)
await page.screenshot({ path: `${out}/progress.png`, fullPage: true })
const b = await page.locator('.pl').boundingBox()
await page.mouse.move(b.x + 6, b.y + 40)
check(/^1 on \d+ \w+$/.test(await txt('[data-test=p-words]')), `finger on the first day: ${await txt('[data-test=p-words]')}`)
await page.mouse.move(b.x + 6, b.y - 60)
check(await txt('[data-test=p-words]') === '5 +1 in the last 7 days', 'finger away: today again')
await page.click('.study-top .close'); await page.waitForSelector('.bars')
check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
