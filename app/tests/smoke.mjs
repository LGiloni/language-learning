// End-to-end check on a phone-sized screen. Needs `npm run build` and `npx vite preview --port 4173` running.
// Usage: node tests/smoke.mjs <screenshot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const DAY = 86400e3
const browser = await chromium.launch({ channel: 'msedge' })
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })).newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const total = async () => Number(await page.getAttribute('[data-test=total]', 'data-n'))
const extra = async () => (await page.locator('[data-test=extra]').count()) ? parseInt(await page.textContent('[data-test=extra]')) : 0
const setOffset = async (ms) => { await page.evaluate((v) => localStorage.setItem('dutch.debugOffsetMs', String(v)), ms); await page.reload() }
const prog = () => page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1') || 'null'))

await page.goto(URL)
await page.evaluate(() => localStorage.clear())
await page.reload()
check(await total() === 10, 'fresh start: 10 new words to study')
await page.screenshot({ path: `${out}/1-home.png` })
check(await page.locator('[data-test=split] span').count() >= 1 && (await page.textContent('[data-test=split]')).includes('new'), `today split at the top: ${(await page.textContent('[data-test=split]')).replace(/\s+/g, ' ')}`)
check((await page.textContent('[data-fc-detail]')).startsWith('Tomorrow') && await page.locator('.bars .bar').count() === 7, 'week chart: today and 6 days, tomorrow in one line')
await page.click('.bar[data-i="3"]')
check(/^\w+ \d+ · \d+ NL→EN · ~\d+ new/.test(await page.textContent('[data-fc-detail]')), `tap a bar: ${await page.textContent('[data-fc-detail]')}`)

await page.click('[data-act=study]')
check((await page.textContent('.word')).trim() === 'ik', 'first card is "ik"')
await page.screenshot({ path: `${out}/2-front.png` })
await page.click('.flash')
check(await page.isVisible('.grade.g3'), 'tap shows the answer and grade buttons')
await page.screenshot({ path: `${out}/3-back.png` })

// undo
await page.click('.grade.g3')
const second = (await page.textContent('.word')).trim()
await page.click('[data-act=undo]')
check((await page.textContent('.word')).trim() === 'ik', `undo brings back "ik" (was on "${second}")`)

// study everything with Good: 10 new words, each twice (learning step), then done
let answers = 0
const easyNew = [], easyAgain = []
while (await page.isVisible('.flash') && answers < 60) {
  if (!(await page.isVisible('.grade.g3'))) await page.click('[data-act=reveal]')
  if (answers === 7) await page.screenshot({ path: `${out}/4-noun.png` })
  const isNew = await page.isVisible('.tag.new'), easyOff = await page.isDisabled('.grade.g4')
  if (isNew) easyNew.push(!easyOff); else easyAgain.push(easyOff)
  await page.click('.grade.g3'); answers++
}
check(answers === 20, `10 new words answered twice each (got ${answers} answers)`)
check(easyNew.length === 10 && easyNew.every(Boolean) && easyAgain.length === 10 && easyAgain.every(Boolean), `Easy open on a first view, greyed when the word comes back the same day (${easyNew.filter(Boolean).length}/${easyNew.length}, ${easyAgain.filter(Boolean).length}/${easyAgain.length})`)
check(await page.isVisible('.done'), 'done screen after the session')
await page.screenshot({ path: `${out}/5-done.png` })
let p = await prog()
const rev = Object.values(p.cards).filter((c) => c.dir === 'en-nl')
check(rev.length === 10 && rev.every((c) => c.availableFrom > Date.now()), '10 English to Dutch cards created, starting tomorrow')

await page.click('[data-act=home]')
check(await total() === 0 && (await page.textContent('.hero')).includes('Done for today') && await extra() === 0, 'home: done for today, no Extra yet')
await page.click('[data-act=more]')
check(await total() === 10, '+10 new words adds 10 for today')

// tomorrow: the 10 Dutch to English reviews come first, their English to Dutch cards wait a day; 10 new words
await setOffset(1 * DAY)
let split = await page.textContent('[data-test=split]')
const num = (label) => Number(split.match(new RegExp(`(\\d+) ${label}`))?.[1] ?? 0)
check(num('NL→EN') === 10 && num('new') === 10 && await extra() === 0, `tomorrow: 10 Dutch to English reviews + 10 new words, English to Dutch waits (${split.trim()})`)
await page.click('[data-act=study]')
let n1 = 0
while (await page.isVisible('.flash') && n1 < 80) {
  if (!(await page.isVisible('.grade.g3'))) await page.click('[data-act=reveal]')
  check(!(await page.isVisible('.word.en')) || n1 < 0, 'no English to Dutch card on the day its Dutch card is due')
  await page.click('.grade.g3'); n1++
}
await page.click('[data-act=home]')
// the day after: the first 10 words' English to Dutch cards come, under Extra only
await setOffset(2 * DAY)
split = await page.textContent('[data-test=split]')
const ex = await extra(), before = await total()
check(ex === 10 && num('new') === 10 && !split.includes('EN→NL'), `day 3: ${ex} English to Dutch cards under Extra, not in Today (${split.trim()})`)
await page.screenshot({ path: `${out}/6-home-extra.png` })
// Today: Dutch to English reviews first, then the new words, never English to Dutch
await page.click('[data-act=study]')
const kinds = []
while (await page.isVisible('.flash') && kinds.length < 80) {
  kinds.push(await page.isVisible('.word.en') ? 'E' : await page.isVisible('.tag.new') ? 'n' : 'r')
  await page.click('[data-act=reveal]'); await page.click('.grade.g3')
}
check(!kinds.includes('E') && /^r*n{10}r*$/.test(kinds.join('')), `Today: reviews, then new words (${kinds.join('')})`)
check((await page.textContent('.done h1')) === 'Done for today!' && await extra() === ex, 'finish screen: done for today, with the Extra button')
await page.screenshot({ path: `${out}/6-done-extra.png` })
await page.click('[data-act=home]')
check(await total() === 0 && await extra() === ex, `home: done for today (was ${before}), Extra still there (${ex})`)
// skipped for a day: Extra waits, Today is not changed by it
await setOffset(3 * DAY)
check(await extra() >= ex && num('EN→NL') === 0 && (await prog()).days && Number((await page.textContent('[data-test=split]')).match(/(\d+) new/)[1]) === 10, `a skipped Extra waits (${await extra()}), still 10 new words`)
// add it to today: one list, English to Dutch last; it can be taken out again
const today4 = await total(), ex4 = await extra()
await page.click('[data-act=extra]')
check(await total() === today4 + ex4 && /EN→NL/.test(await page.textContent('[data-test=split]')), `added to today: ${today4} + ${ex4} = ${await total()}`)
await page.screenshot({ path: `${out}/6-home-added.png` })
await page.click('[data-act=extra]')
check(await total() === today4 && await extra() === ex4, 'taken out again')
await page.click('[data-act=extra]')
await page.click('[data-act=study]')
const ek = []
while (await page.isVisible('.flash') && ek.length < 100) {
  const en = await page.isVisible('.word.en')
  if (en && !ek.includes('E')) await page.screenshot({ path: `${out}/6-reverse.png` })
  ek.push(en ? 'E' : await page.isVisible('.tag.new') ? 'n' : 'r')
  await page.click('[data-act=reveal]'); await page.click('.grade.g3')
}
const ks = ek.join('')
check(ks.lastIndexOf('n') < ks.indexOf('E') && ks.includes('n') && (ks.match(/E/g) ?? []).length >= ex4 && (await page.textContent('.done h1')) === 'Done for today!', `one session: reviews, new words, then English to Dutch (${ks})`)
await page.click('[data-act=home]')
check(await total() === 0 && !(await page.isVisible('[data-act=extra]')), 'home: all done, nothing to add')
// stopping while words come back in a few minutes is not "done for today"
await page.click('[data-act=more]'); await page.click('[data-act=study]')
await page.click('[data-act=reveal]'); await page.click('.grade.g3'); await page.click('[data-act=home]')
p = await prog(); p.days[Object.keys(p.days).sort().at(-1)].extraNew = 0
await page.evaluate((v) => localStorage.setItem('dutch.progress.v1', JSON.stringify(v)), p); await page.reload()
check(await total() === 1 && (await page.textContent('.hero')).includes('to study'), 'a word that comes back in 10 minutes still counts as to study')
// next day: not added by itself
await setOffset(4 * DAY)
check(!(await page.isVisible('[data-test=extra-on]')), 'the next day starts without English to Dutch')

// two weeks later: reviews due, quick mode shows only reviews
await setOffset(14 * DAY)
await page.screenshot({ path: `${out}/7-home-reviews.png` })
await page.click('[data-act=quick]')
await page.click('[data-act=reveal]')
check(!(await page.isVisible('.tag.new')), 'quick mode: first card is a review, not a new word')
await page.click('[data-act=home]')

// backlog: 70 overdue reviews -> new words halved
p = await prog()
for (let i = 0; i < 70; i++) {
  const k = `fake${i}|nl-en`
  p.cards[k] = { key: k, entryId: `fake${i}`, dir: 'nl-en', fsrs: { stability: 5, stabilityFast: 5, difficulty: 5, state: 2, scheduleStatus: 'review', dueAt: new Date(Date.now() - DAY).toISOString(), lastReviewAt: new Date(Date.now() - 6 * DAY).toISOString(), cardId: `fake${i}`, reps: 3, lapses: 0, scheduledDays: 5, learningStep: 0 } }
}
await page.evaluate((v) => { localStorage.setItem('dutch.progress.v1', JSON.stringify(v)); localStorage.setItem('dutch.debugOffsetMs', '0') }, p)
await page.reload()
const backlogNew = Number((await page.textContent('[data-test=split]')).match(/(\d+) new/)?.[1] ?? 0)
check(backlogNew < 10, `big backlog: fewer new words today (${backlogNew})`)
await page.screenshot({ path: `${out}/8-backlog.png` })
// the same pile on the English to Dutch side does not lower the new words
for (const c of Object.values(p.cards)) if (c.entryId.startsWith('fake')) { delete p.cards[c.key]; c.dir = 'en-nl'; c.key = `${c.entryId}|en-nl`; p.cards[c.key] = c }
await page.evaluate((v) => localStorage.setItem('dutch.progress.v1', JSON.stringify(v)), p); await page.reload()
check(Number((await page.textContent('[data-test=split]')).match(/(\d+) new/)?.[1] ?? 0) > backlogNew && await extra() >= 70, `70 skipped Extra cards: new words stay (Extra ${await extra()})`)

// settings persist
await page.click('.tabs >> text=Settings')
await page.waitForSelector('details.sect')
await page.evaluate(() => document.querySelectorAll('details.sect').forEach((d) => (d.open = true))) // in one step, see settings.mjs
await page.$eval('[data-slide=newPerDay]', (el) => {
  el.value = String(JSON.parse(el.dataset.values).indexOf(5))
  el.dispatchEvent(new Event('input', { bubbles: true }))
  el.dispatchEvent(new Event('change', { bubbles: true }))
})
check((await page.textContent('.slider:has([data-slide=newPerDay]) output')) === '5', 'slider label shows 5')
await page.waitForTimeout(200)
await page.click('.toggle:has([data-toggle=autoplay])')
await page.reload()
p = await prog()
check(p.settings.newPerDay === 5 && p.settings.autoplay === false, 'settings saved after reload')
await page.screenshot({ path: `${out}/9-settings.png` })

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} check(s) failed` : 'all checks passed')
process.exit(failed ? 1 : 0)
