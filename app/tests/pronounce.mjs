// Pronunciation practice: mic buttons, record and play back (fake microphone), speech check (mocked recogniser).
// Usage: node tests/pronounce.mjs <shot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', permissions: ['microphone'] })
const page = await ctx.newPage()
await page.addInitScript(() => {
  window.__played = []
  HTMLMediaElement.prototype.play = function () { window.__played.push(this.src); setTimeout(() => this.onended?.(), 50); return Promise.resolve() }
  speechSynthesis.speak = (u) => { window.__played.push('voice:' + u.text); setTimeout(() => u.onend?.(), 50) }
  window.__heard = ['hallo']
  window.__recErr = null
  window.webkitSpeechRecognition = class {
    start() {
      setTimeout(() => {
        if (window.__recErr) this.onerror?.({ error: window.__recErr })
        else this.onresult?.({ results: [window.__heard.map((t) => ({ transcript: t }))] })
        this.onend?.()
      }, 200)
    }
    stop() {}
    abort() {}
  }
  window.SpeechRecognition = window.webkitSpeechRecognition
})
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const sheet = () => page.locator('.practice .sheet-in')

await page.goto(URL)
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('dutch.readView', 'lines'); localStorage.setItem('dutch.progress.v1', JSON.stringify({ version: 1, cards: {}, days: {}, log: [], settings: { practiceMic: true }, settingsVersion: 3 })) })
await page.reload()

// study card: mic on the front, opens the practice sheet without turning the card
await page.click('[data-act=study]')
check(await page.locator('.front [data-mic]').count() === 1, 'study card front has a mic button')
const word = (await page.locator('.front .word').textContent()).trim()
await page.click('.front [data-mic]')
await page.waitForSelector('.practice:not([hidden])')
check((await page.locator('.ptarget').textContent()) === word, `practice sheet shows "${word}"`)
check(await page.locator('.flash.revealed').count() === 0, 'card not revealed by the mic')
await page.keyboard.press('Space')
check(await page.locator('.flash.revealed').count() === 0, 'space does not turn the card while practising')

// record and play back (fake microphone)
await page.click('[data-p=rec]')
await page.waitForSelector('[data-p=rec]:has-text("Stop")')
await page.waitForTimeout(800)
await page.click('[data-p=rec]')
await page.waitForSelector('[data-p=mine]')
check(true, 'recording made, "Play mine" shown')
await page.evaluate(() => (window.__played = []))
await page.click('[data-p=both]')
await page.waitForFunction(() => window.__played.length >= 2, null, { timeout: 8000 })
let played = await page.evaluate(() => window.__played)
check((played[0].startsWith('voice:') || played[0].includes('/audio/')) && played[1].startsWith('blob:'), `"Dutch, then mine" plays the voice, then the recording`)

// speech check: the word is heard
await page.evaluate((w) => (window.__heard = [w.replace(/^(de|het) /, '')]), word)
await page.click('[data-p=check]')
await page.waitForSelector('.pscore')
let score = await page.locator('.pscore').textContent()
check(score.startsWith('100%'), `check scores the word (${score.slice(0, 4)})`)
await page.click('[data-p=close]')
check(await page.locator('.practice').isHidden(), 'sheet closes')

// sentence with numbers: digits from the recogniser count as the Dutch words
await page.goto(URL + '#/read/cafe')
const sent = page.locator('.sent', { hasText: 'zeven euro vijftig' })
await sent.locator('[data-mic]').click()
await page.evaluate(() => (window.__heard = ['dat is dan €7,50', 'dat is dan zeven euro vijftig']))
await page.click('[data-p=check]')
await page.waitForSelector('.pscore')
score = await page.locator('.pscore').textContent()
check(score.startsWith('100%'), `"Dat is dan zeven euro vijftig." heard as €7,50 scores 100% (${score.slice(0, 4)})`)

// best of the alternatives, and missed words marked
await page.evaluate(() => (window.__heard = ['dat is zeven', 'dat is dan zeven euro']))
await page.click('[data-p=check]')
await page.waitForFunction(() => document.querySelectorAll('.ptarget .miss').length > 0)
const miss = await page.locator('.ptarget .miss').allTextContents()
score = await page.locator('.pscore').textContent()
check(miss.join(' ') === 'vijftig.' && score.startsWith('83%'), `missed words marked (${miss.join(' ')}), best alternative used (${score.slice(0, 4)})`)
await page.screenshot({ path: `${out}/practice.png` })
await page.click('[data-p=close]')
check((await sent.locator('.score').textContent()) === '83%', 'reader: the sentence shows its last score after a check')
await sent.locator('[data-mic]').click()
// arrows to the next and previous sentence, and tap a word to hear it alone
const n = await page.locator('.sent [data-mic]').count()
const firstText = await page.locator('.ptarget').textContent()
const pos = await page.locator('.pnav span').textContent()
check(/^\d+ \/ \d+$/.test(pos) && pos.endsWith(`/ ${n}`), `sheet shows its place in the text (${pos})`)
await page.click('[data-p=fwd]')
const nextText = await page.locator('.ptarget').textContent()
const k = Number(pos.split(' ')[0])
check(nextText !== firstText && nextText === (await page.locator('.sent [data-mic]').nth(k).getAttribute('data-mic')), `› goes to the next sentence ("${nextText}")`)
await page.click('[data-p=prev]')
check((await page.locator('.ptarget').textContent()) === firstText, '‹ goes back')
await page.evaluate(() => (window.__played = []))
const w = page.locator('.ptarget .pw').nth(1)
const wtext = await w.getAttribute('data-pw')
await w.click()
await page.waitForFunction(() => window.__played.length > 0)
const pl = await page.evaluate(() => window.__played)
check(pl.length === 1 && (pl[0] === 'voice:' + wtext || pl[0].includes('/audio/')), `tapping "${wtext}" plays only that word (${pl[0].slice(-30)})`)

// offline: a clear message
await page.evaluate(() => (window.__recErr = 'network'))
await page.click('[data-p=check]')
await page.waitForSelector('.perr')
check((await page.locator('.perr').textContent()).includes('needs internet'), 'no internet: says the check needs internet')
await page.click('[data-p=close]')

// reader word sheet has a mic too
await page.locator('.w', { hasText: /^koffie$/ }).first().click()
check(await page.locator('.sheet-in [data-mic]').count() === 1, 'word sheet has a mic button')

// setting off: no mic on study cards, Read keeps it
await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('dutch.progress.v1')) ?? { version: 1, cards: {}, days: {}, log: [], settings: {} }; p.settings.practiceMic = false; localStorage.setItem('dutch.progress.v1', JSON.stringify(p)) })
await page.reload()
check(await page.locator('.sent [data-mic]').count() > 0, 'setting off: Read still has the mic')
await page.goto(URL + '#/'); await page.reload()
await page.click('[data-act=study]')
check(await page.locator('.flash [data-mic]').count() === 0, 'setting off: no mic on study cards')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
