// Reading: text list, tap a word, tap a sentence, English toggle, 'Study this word next'. Usage: node tests/read.mjs <shot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const browser = await chromium.launch({ channel: 'msedge' })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' })
const page = await ctx.newPage()
await page.addInitScript(() => {
  window.__said = []
  HTMLMediaElement.prototype.play = function () { window.__said.push('clip'); return Promise.resolve() }
  speechSynthesis.speak = (u) => window.__said.push(u.text)
})
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const prog = () => page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1') || 'null'))

await page.goto(URL)
await page.evaluate(() => localStorage.clear())
await page.goto(URL + '#/read')
await page.reload()
const rows = await page.locator('.trow').count()
check(rows === 22, `text list shows ${rows} texts`)
check((await page.locator('h2.group').allTextContents()).join('|') === 'Your books|Short texts|Story: Daniel in Zwolle', 'groups: your books, short texts, the story')
check((await page.locator('.trow .pill').first().textContent()).includes('0% known'), 'new user knows 0%')
await page.screenshot({ path: `${out}/read-list.png` })

// open the first text (In het café)
await page.click('.trow >> nth=0')
await page.waitForSelector('[data-text]')
check(page.url().endsWith('#/read/cafe'), 'opens the cafe text')
const words = await page.locator('.sent >> nth=0 >> .w').count()
check(words >= 4, `first sentence has ${words} linked words`)

// tap a word that is a form: 'wilt' -> willen
await page.locator('.w', { hasText: /^wilt$/ }).first().click()
await page.waitForSelector('[data-sheet]:not([hidden])')
let sheet = await page.locator('.sheet-in').textContent()
check(sheet.includes('willen') && sheet.includes('is a form of') && /want/.test(sheet), 'tap "wilt": shows willen, its form and meaning')
check(await page.locator('[data-act=queue]').count() === 1, 'unstudied pack word offers "Study this word next"')
await page.screenshot({ path: `${out}/read-word.png` })

// study this word next
await page.click('[data-act=queue]')
let p = await prog()
const day = Object.values(p.days)[0]
check(p.queued?.includes('willen') && day.extraNew === 1, 'queued willen and added one extra new word')
check((await page.locator('.sheet-in').textContent()).includes('Comes next'), 'sheet says it comes next')
await page.click('[data-act=sheet-close]')
check(await page.locator('[data-sheet]').isHidden(), 'sheet closes')

// a word not in the app pack yet (batch 2 or the texts' glossary): meaning, no study button
const x = page.locator('.w.x').first()
const xw = await x.textContent()
await x.click()
sheet = await page.locator('.sheet-in').textContent()
check(sheet.length > xw.length + 3 && (await page.locator('[data-act=queue]').count()) === 0, `word outside the pack ("${xw}") shows a meaning, no study button`)
await page.click('[data-act=sheet-close]')

// tap a sentence: English shows; tap again: hides
await page.locator('.sent >> nth=1 >> .entoggle').click()
check(await page.locator('.sent >> nth=1 >> .en').count() === 1, 'EN shows the English of one sentence')
await page.locator('.sent >> nth=1 >> .entoggle').click()
check(await page.locator('.sent >> nth=1 >> .en').count() === 0, 'tap again hides it')

// sentence speaker plays (phone voice or clip), and does not toggle the English
await page.evaluate(() => (window.__said = []))
await page.locator('.sent >> nth=0 >> [data-say]').click()
const said = await page.evaluate(() => window.__said)
check(said.length === 1 && (said[0] === 'clip' || said[0].startsWith('Hallo') || said[0].length > 5), `sentence audio plays (${said[0]})`)
check(await page.locator('.sent >> nth=0 >> .en').count() === 0, 'speaker does not open the English')

// English for all
await page.click('[data-act=read-en]')
check(await page.locator('.sent .en').count() === await page.locator('.sent').count(), 'English button shows every translation')
await page.screenshot({ path: `${out}/read-text.png` })
await page.click('[data-act=read-en]')

// the queued word comes first when studying
await page.goto(URL + '#/')
await page.click('[data-act=study]')
const front = await page.locator('.front .word').textContent()
check(front.trim() === 'willen', `first new card is the queued word (${front.trim()})`)
await page.click('[data-act=reveal]')
await page.click('.grade.g3')
p = await prog()
check(!p.queued?.includes('willen'), 'queued list cleared once studied')

// the studied word is no longer underlined, coverage goes up
await page.goto(URL + '#/read/cafe')
const cls = await page.locator('.w', { hasText: /^wilt$/ }).first().getAttribute('class')
check(cls.includes(' k'), 'studied word shown as known')
await page.goto(URL + '#/read')
check(!(await page.locator('[data-cov=cafe]').textContent()).startsWith('0%'), 'cafe coverage above 0%')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
