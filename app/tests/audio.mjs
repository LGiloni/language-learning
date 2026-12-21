// Recorded audio: plays the file for words and sentences that have one, slow = 0.75 speed, phone voice otherwise.
// Uses a fake audio/index.json and fake mp3 files, so it runs before the real recordings exist.
// Usage: node tests/audio.mjs <shot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const browser = await chromium.launch({ channel: 'msedge' })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }

// first new card is "ik"; its example "Ik ben moe." The sentence of "je" has no file: phone voice.
const index = { 'ik': 'aaaa000000000001.mp3', 'Ik ben moe.': 'aaaa000000000002.mp3', 'Hoe gaat het met je?': 'aaaa000000000003.mp3' }
await page.route('**/audio/index.json', (r) => r.fulfill({ json: index }))
await page.route('**/audio/*.mp3', (r) => r.fulfill({ contentType: 'audio/mpeg', body: Buffer.alloc(417) }))
await page.addInitScript(() => {
  window.__played = []
  HTMLMediaElement.prototype.play = function () { window.__played.push({ src: this.src.split('/').pop(), rate: this.playbackRate }); return Promise.resolve() }
  window.__tts = []
  const s = window.speechSynthesis
  s.speak = (u) => window.__tts.push(u.text)
})
const played = () => page.evaluate(() => window.__played)
const tts = () => page.evaluate(() => window.__tts)

await page.goto(URL)
await page.evaluate(() => localStorage.clear())
await page.reload()
await page.click('[data-act=study]')
await page.waitForTimeout(300)
let p = await played()
check(p.length === 1 && p[0].src === 'aaaa000000000001.mp3' && p[0].rate === 1, `autoplay plays the recording of "ik" (${JSON.stringify(p)})`)
await page.click('[data-act=reveal]')
await page.click('.ex-nl .speak')
p = await played()
check(p.at(-1)?.src === 'aaaa000000000002.mp3', 'sentence button plays the sentence recording')
check((await tts()).length === 0, 'phone voice not used when a recording exists')

// a card without a recording falls back to the phone voice
await page.click('.grade.g3')
await page.waitForTimeout(200)
const t = await tts()
check(t.length === 1, `no recording: phone voice says "${t[0]}"`)

// slow voice: same file at 0.75 speed
await page.goto(URL + '#/settings')
await page.click('summary:has-text("Audio")')
await page.waitForSelector('[data-test=voice]')
check((await page.textContent('[data-test=voice]')).includes('recorded Dutch voice for all 3'), 'settings say the recorded voice is used')
await page.click('label:has([data-toggle=slowVoice])')
await page.click('[data-say="Hoe gaat het met je?"]')
p = await played()
check(p.at(-1)?.src === 'aaaa000000000003.mp3' && p.at(-1)?.rate === 0.75, `slow voice plays at 0.75 (${JSON.stringify(p.at(-1))})`)
await page.screenshot({ path: `${out}/a1-settings-audio.png` })

// no index (before recordings exist): phone voice everywhere, no errors
await page.unroute('**/audio/index.json')
await page.route('**/audio/index.json', (r) => r.fulfill({ status: 404, body: 'not found' }))
await page.goto(URL)
await page.evaluate(() => localStorage.clear())
await page.reload()
await page.click('[data-act=study]')
await page.waitForTimeout(300)
check((await played()).length === 0 && (await tts()).length === 1, 'without recordings the phone voice is used')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} check(s) failed` : 'all checks passed')
process.exit(failed ? 1 : 0)
