// Read aloud in the reader: read on, the app follows and scores each stretch, a marker keeps your place.
// The mic plays tests/fixtures/read-two-sentences.wav (two recorded sentences, a pause, silence); Supabase is faked.
// Usage: node tests/aloud.mjs <shot-dir>
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const REF = 'lhgfcxvcrpkkvlccdirm'
const wav = fileURLToPath(new globalThis.URL('fixtures/read-two-sentences.wav', import.meta.url))
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', permissions: ['microphone'] })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }

// ---------- fake server: signed in, approved; scoring reads a set stretch of the reference each time ----------
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const user = { id: '00000000-0000-0000-0000-000000000001', email: 'tester@example.com', aud: 'authenticated', role: 'authenticated' }
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', exp })}.sig`
const session = JSON.stringify({ access_token: jwt, refresh_token: 'r', expires_in: 3600, expires_at: exp, token_type: 'bearer', user })
const calls = []
// call 1: the first sentence (9 words) and 3 words of the second; call 2: the rest of the second
const plan = [[0, 12], [3, 8]]
await ctx.route(`https://${REF}.supabase.co/**`, async (route) => {
  const req = route.request(), u = new globalThis.URL(req.url())
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  const json = (body, status = 200) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors, body: '' })
  if (u.pathname === '/rest/v1/rpc/is_allowed') return json(true)
  if (u.pathname === '/rest/v1/progress') return req.method() === 'GET' ? json([]) : route.fulfill({ status: 201, headers: cors, body: '' })
  if (u.pathname === '/auth/v1/user') return json(user)
  if (u.pathname === '/functions/v1/pron') {
    const text = u.searchParams.get('text')
    const [a, b] = plan[calls.length] ?? [0, 0]
    calls.push({ text, size: req.postDataBuffer()?.length ?? 0 })
    const ws = text.replace(/[.,!?"]/g, '').split(/\s+/)
    return json({ status: 'Success', heard: '', score: 80, words: ws.map((w, i) => (i >= a && i < b
      ? { word: w.toLowerCase(), accuracy: i === a + 1 ? 50 : 92, error: i === a + 1 ? 'Mispronunciation' : 'None', sounds: [] }
      : { word: w.toLowerCase(), accuracy: 0, error: 'Omission', sounds: [] })) })
  }
  return json({ error: `not faked: ${req.method()} ${u.pathname}` }, 404)
})

await page.goto(URL)
await page.evaluate(([k, s]) => { localStorage.clear(); localStorage.setItem(k, s) }, [`sb-${REF}-auth-token`, session])
await page.goto(URL + '#/read/story-1')
await page.reload()
await page.waitForSelector('.prose')
await page.waitForSelector('[data-act=ra-open]', { timeout: 10000 })
check(true, 'signed in: the play bar has a read-aloud mic')

await page.click('[data-act=ra-open]')
await page.waitForSelector('.ra-what:has-text("Listening")')
check(await page.locator('[data-ps="0"].here').count() === 1, 'read aloud: listening, marker at sentence 1')
await page.waitForFunction(() => document.querySelector('[data-ps="1"]')?.classList.contains('here') && !!document.querySelector('[data-ps="1"] .said .hit'), null, { timeout: 20000 })
check(calls.length >= 1 && calls[0].text.startsWith('Daniel komt uit Canada.') && calls[0].size > 10000, `first stretch scored against the next sentences (${calls[0]?.size} bytes)`)
check(await page.locator('[data-ps="0"] .said .hit').count() >= 5 && await page.locator('[data-ps="0"] .said .miss').count() === 1, 'sentence 1 coloured: green, one red word')
check(await page.locator('[data-ps="1"] .said .hit').count() === 3 && await page.locator('[data-ps="1"].here').count() === 1, 'sentence 2 read in part: its first words coloured, the marker stays there')
await page.screenshot({ path: `${out}/aloud-reading.png` })
await page.waitForFunction(() => document.querySelector('[data-ps="2"]')?.classList.contains('here'), null, { timeout: 20000 })
check(calls.length === 2 && calls[1].text.startsWith('Zijn huis is klein'), 'second stretch: goes on from the sentence read in part')
check(await page.locator('[data-ps="1"] .said .hit').count() >= 6, 'sentence 2 finished: all its words coloured')
const p = await page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1')))
check(p.spoken['Daniel komt uit Canada. Hij woont nu in Zwolle.'] > 0 && p.spokenMarks['Zijn huis is klein, maar het is mooi.']?.length === 8, 'scores and word colours kept for both sentences')
check(await page.evaluate(() => JSON.parse(localStorage.getItem('dutch.aloudAt'))['t:story-1']) === 2, 'marker saved: go on from sentence 3')
await page.click('[data-act=ra-stop]')
await page.waitForSelector('.ra-what:has-text("Go on from 3")', { timeout: 10000 })
check(true, 'Stop: "Go on from 3"')
await page.screenshot({ path: `${out}/aloud-stopped.png` })
await page.click('[data-act=ra-close]')
check(await page.locator('[data-act=ra-open]').count() === 1 && await page.locator('[data-ps="0"] .w').count() > 3, 'close: the play bar and tappable words again')

// next time: starts at the marker; redo a sentence from the sentence sheet
await page.reload()
await page.waitForSelector('[data-act=ra-open]')
await page.click('[data-act=ra-open]')
await page.waitForSelector('[data-ps="2"].here')
check((await page.textContent('[data-player] .pl-pos')).startsWith('3 /'), 'opened again: starts at the marker, sentence 3')
await page.click('[data-act=ra-stop]')
await page.waitForSelector('[data-act=ra-close]')
await page.click('[data-act=ra-close]')
await page.locator('[data-ps="0"]').dispatchEvent('click')
await page.click('[data-act=ra-from]')
await page.waitForSelector('[data-ps="0"].here')
check(true, 'sentence sheet: "Read aloud from here" moves the marker back to redo sentence 1')
await page.click('[data-act=ra-stop]')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
