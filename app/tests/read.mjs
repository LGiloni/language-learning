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
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('dutch.readView', 'lines') })
await page.goto(URL + '#/read')
await page.reload()
await page.waitForSelector(".trow")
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

// a word not in the app pack (the texts' own glossary): meaning, no study button
await page.goto(URL + '#/read/story-5')
await page.waitForSelector('.w.x')
await page.locator('.w', { hasText: /^Koningsdag$/ }).first().click()
sheet = await page.locator('.sheet-in').textContent()
check(sheet.includes("King's Day") && (await page.locator('[data-act=queue]').count()) === 0, 'glossary word "Koningsdag" shows its meaning, no study button')

// book view (the default): paragraphs, a word sheet with its sentence, the sentence sheet, English, back to lines
await page.evaluate(() => localStorage.removeItem('dutch.readView'))
await page.goto(URL + '#/read/story-1')
await page.waitForSelector('.prose')
const paras = await page.locator('.prose .para').count()
check(paras >= 5 && (await page.locator('.sent').count()) === 0, `book view: text as ${paras} paragraphs, no sentence rows`)
await page.screenshot({ path: `${out}/read-book.png` })
await page.locator('.prose .w', { hasText: /^huis$/ }).first().click()
sheet = await page.locator('.sheet-in').textContent()
check(/house/.test(sheet) && (await page.locator('.sheet-sent [data-say]').count()) === 1 && (await page.locator('.sheet-sent [data-mic]').count()) === 1, 'word sheet: meaning, plus play and practise for its sentence')
await page.click('.sheet-sent [data-act=sheet-en]')
check(await page.locator('.sheet-sent .en').isVisible(), 'EN in the sheet shows the sentence in English')
await page.screenshot({ path: `${out}/read-book-word.png` })
await page.click('[data-act=sheet-close]')
await page.locator('[data-ps="0"]').dispatchEvent('click')
sheet = await page.locator('.sheet-in').textContent()
check(sheet.includes('Hij woont nu in Zwolle') && (await page.locator('.sheet-sent .nl .w').count()) > 2, 'tap between words: the whole sentence, words tappable')
await page.click('[data-act=sheet-close]')
await page.click('[data-act=read-en]')
const nSent = await page.locator('.prose .ps').count()
check((await page.locator('.ps-en').count()) === nSent && (await page.locator('.ps-en').first().textContent()).includes('Canada'), `English: a translation under each of the ${nSent} sentences`)
await page.reload(); await page.waitForSelector('.prose')
check((await page.locator('.ps-en').count()) === nSent, 'English stays on after a reload')
await page.click('[data-act=read-en]')
await page.click('[data-act=read-view]')
await page.waitForSelector('.sent')
check((await page.locator('.prose').count()) === 0, 'Lines: one sentence a row again')
await page.click('[data-act=read-view]')
await page.waitForSelector('.prose')
check(true, 'and back to the book view')

// the player: play, the sentence being read is marked and moves on; pause; next; play from a sentence
await page.click('[data-act=pl-play]')
await page.waitForSelector('[data-ps="0"].cur')
await page.waitForSelector('[data-ps="1"].cur', { timeout: 20000 })
check(await page.locator('.pl-main[aria-label=Pause]').count() === 1, 'play: sentence 1, then sentence 2 marked while it reads')
await page.click('[data-act=pl-play]')
check(await page.locator('.pl-main[aria-label=Play]').count() === 1, 'pause')
await page.click('[data-act=pl-next]')
check((await page.textContent('[data-pl-pos]')).startsWith('3 /') && await page.locator('[data-ps="2"].cur').count() === 1, 'next sentence while paused: 3 marked, nothing plays')
await page.locator('[data-ps="5"]').dispatchEvent('click')
await page.click('[data-act=play-from]')
await page.waitForSelector('[data-ps="5"].cur')
check(await page.locator('.pl-main[aria-label=Pause]').count() === 1 && (await page.textContent('[data-pl-pos]')).startsWith('6 /'), 'sentence sheet: "Play from here" plays from sentence 6')
await page.screenshot({ path: `${out}/read-player.png` })
await page.click('[data-act=pl-play]')
await page.click('[data-act=read-en]')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
