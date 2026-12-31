// Settings, word list, backup and leech checks on a phone-sized screen.
// Needs the built app on http://localhost:4173. Usage: node tests/settings.mjs <screenshot-dir>
import { chromium } from 'playwright-core'
import { readFileSync, writeFileSync } from 'node:fs'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const DAY = 86400e3
const browser = await chromium.launch({ channel: 'msedge' })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, acceptDownloads: true })
const page = await ctx.newPage()
page.on('dialog', (d) => d.accept())
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const total = async () => Number(await page.getAttribute('[data-test=total]', 'data-n'))
const extra = async () => (await page.locator('[data-test=extra]').count()) ? parseInt(await page.textContent('[data-test=extra]')) : 0
const prog = () => page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1') || 'null'))
const setProg = async (p) => { await page.evaluate((v) => localStorage.setItem('dutch.progress.v1', JSON.stringify(v)), p); await page.reload() }
// wait for the first draw, then find and open in one step ($$eval does it in two: a redraw in between leaves the new sections closed)
const openAll = async () => { await page.waitForSelector('details.sect'); await page.evaluate(() => document.querySelectorAll('details.sect').forEach((d) => (d.open = true))) }

await page.goto(URL)
await page.evaluate(() => localStorage.clear())
await page.goto(URL + '#/settings')
await page.screenshot({ path: `${out}/s1-settings-top.png` })
await openAll()
await page.screenshot({ path: `${out}/s2-settings-open.png`, fullPage: true })

// learning steps: bad input refused, good input saved and used
await page.fill('[data-steps=learningSteps]', 'abc')
await page.press('[data-steps=learningSteps]', 'Tab')
check(await page.getAttribute('[data-steps=learningSteps]', 'class') === 'bad', 'bad learning steps are refused')
await page.fill('[data-steps=learningSteps]', '3m 30m')
await page.press('[data-steps=learningSteps]', 'Tab')
await page.waitForTimeout(200)
check((await prog()).settings.learningSteps === '3m 30m', 'learning steps "3m 30m" saved')
await page.goto(URL + '#/')
await page.click('[data-act=study]')
await page.click('[data-act=reveal]')
const again = await page.textContent('.grade.g1 span'), good = await page.textContent('.grade.g3 span')
check(again === '3 min' && good === '30 min', `new card uses the steps (Again ${again}, Good ${good})`)

// new first vs reviews: order setting
let p = await prog()
p.settings.newReviewOrder = 'after'
p.settings.learningSteps = '1m 10m'
await setProg(p)

// words: pause the first word, it is skipped; resume brings it back
await page.goto(URL + '#/words')
await page.screenshot({ path: `${out}/s3-words.png` })
await page.click('.wrow:has-text("I") >> nth=0 >> [data-pause]')
p = await prog()
check(p.cards['ik|nl-en']?.suspended === true, 'pause "ik" in the word list')
await page.goto(URL + '#/')
check(await total() === 10, 'still 10 new words today (the next word takes its place)')
await page.click('[data-act=study]')
check((await page.textContent('.word')).trim() !== 'ik', 'paused word does not show up')
await page.goto(URL + '#/words')
await page.click('[data-filter=paused]')
check(await page.locator('.wrow').count() === 1, 'Paused filter shows 1 word')
await page.click('.wrow [data-pause]')
check((await prog()).cards['ik|nl-en'].suspended === false, 'resume "ik"')
await page.click('[data-filter=all]')
await page.fill('[data-search]', 'koffie')
check(await page.locator('.wrow').count() === 1, 'search "koffie" finds de koffie')
await page.fill('[data-search]', '')
await page.dispatchEvent('[data-search]', 'input')
await page.click('[data-wlevel=A1]')
const wcount = async () => Number((await page.textContent('[data-test=wcount]')).split(' ')[0])
check(await wcount() === 635 && await page.locator('.wrow').count() === 100 && await page.locator('.wrow .lvl:text-is("A2")').count() === 0, 'level A1: the 635 A1 words')
await page.click('[data-wkind=phrase]')
const ph = await page.locator('.wrow').count()
check(ph > 30 && ph < 100 && (await page.locator('.wrow').first().textContent()).includes(' '), `A1 phrases only (${ph})`)
await page.click('[data-wlevel=A2]')
check(await page.locator('.wrow .lvl:text-is("A1")').count() === 0 && await page.locator('.wrow').count() < ph, 'A2 phrases')
await page.click('[data-wlevel=all]'); await page.click('[data-wkind=all]')
check(await wcount() === 2830, 'all 2830 again')
await page.click('[data-act=words-more]')
check(await page.locator('.wrow').count() === 300, 'Show more adds 200 rows')

// a card of a phrase taken out of the pack is dropped from the saved progress
p = await prog()
p.cards['geen-idee|nl-en'] = { ...Object.values(p.cards)[0] ?? {}, key: 'geen-idee|nl-en', entryId: 'geen-idee', dir: 'nl-en', fsrs: { stability: 3, stabilityFast: 3, difficulty: 5, state: 2, scheduleStatus: 'review', dueAt: new Date(Date.now() - DAY).toISOString(), lastReviewAt: new Date(Date.now() - 4 * DAY).toISOString(), cardId: 'g', reps: 2, lapses: 0, scheduledDays: 3, learningStep: 0 } }
await setProg(p)
await page.goto(URL + '#/')
await page.reload()
check(!(await prog()).cards['geen-idee|nl-en'], 'a removed phrase\'s card is dropped')

// leech: a card forgotten for the 8th time is marked; with "pause" it is paused
p = await prog()
const lastRev = new Date(Date.now() - 10 * DAY).toISOString()
p.cards['huis|nl-en'] = { key: 'huis|nl-en', entryId: 'huis', dir: 'nl-en', fsrs: { stability: 3, stabilityFast: 3, difficulty: 8, state: 2, scheduleStatus: 'review', dueAt: new Date(Date.now() - DAY).toISOString(), lastReviewAt: lastRev, cardId: 'h', reps: 20, lapses: 7, scheduledDays: 9, learningStep: 0 } }
p.settings.leechAction = 'suspend'
p.settings.newReviewOrder = 'after'
await setProg(p)
await page.goto(URL + '#/')
await page.click('[data-act=study]')
check((await page.textContent('.word')).includes('huis'), 'the overdue review "het huis" comes first')
await page.click('[data-act=reveal]')
await page.click('.grade.g1')
await page.waitForSelector('.toast')
check((await page.textContent('.toast')).includes('leech'), 'leech message shown')
await page.screenshot({ path: `${out}/s4-leech.png` })
p = await prog()
check(p.cards['huis|nl-en'].leech && p.cards['huis|nl-en'].suspended, 'leech marked and paused')

// backup: download, wipe, restore
await page.goto(URL + '#/settings')
await openAll()
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=export]')])
const file = `${out}/backup.json`
await dl.saveAs(file)
const before = Object.keys((await prog()).cards).length
await page.click('[data-act=reset]')
check(Object.keys((await prog()).cards).length === 0, 'delete all progress')
await openAll()
await page.setInputFiles('[data-import]', file)
await page.waitForSelector('.toast:has-text("Backup restored")')
check(Object.keys((await prog()).cards).length === before, `backup restored (${before} cards)`)
writeFileSync(`${out}/notbackup.json`, '{"hello":1}')
await openAll()
await page.setInputFiles('[data-import]', `${out}/notbackup.json`)
await page.waitForTimeout(300)
check(Object.keys((await prog()).cards).length === before, 'a wrong file is refused, progress kept')

// bury siblings: forward card answered today -> its reverse card waits until tomorrow
p = await prog()
p.cards['je|en-nl'] = { key: 'je|en-nl', entryId: 'je', dir: 'en-nl', fsrs: { stability: 0, stabilityFast: 0, difficulty: 0, state: 0, scheduleStatus: 'new', dueAt: new Date().toISOString(), lastReviewAt: null, cardId: 'j', reps: 0, lapses: 0, scheduledDays: 0, learningStep: 0 }, availableFrom: 0 }
;(p.log ??= []).push({ t: Date.now(), key: 'je|nl-en', grade: 3, before: 2, ms: 1000 })
await setProg(p)
await page.goto(URL + '#/')
const withBury = await extra(), day1 = await total()
p.settings.burySiblings = false
await setProg(p)
await page.goto(URL + '#/')
check(await extra() === withBury + 1 && await total() === day1, `bury siblings hides the reverse card of a word seen today (${withBury} vs ${await extra()}); today stays ${day1}`)

// the sliders count for each direction apart: 30 reviews due and 30 new ones waiting per side
{
  const q = await prog(), P = JSON.parse(JSON.stringify(q)), ago = (d) => new Date(Date.now() - d * DAY).toISOString()
  P.cards = {}; P.log = []; P.days = {}
  const ids = JSON.parse(readFileSync('src/data/a1.json', 'utf8')).map((e) => e.id)
  const put = (id, dir, state) => { P.cards[`${id}|${dir}`] = { key: `${id}|${dir}`, entryId: id, dir, availableFrom: 0, fsrs: { stability: 5, stabilityFast: 5, difficulty: 5, state, scheduleStatus: state ? 'review' : 'new', dueAt: ago(1), lastReviewAt: state ? ago(6) : null, cardId: id + dir, reps: state ? 3 : 0, lapses: 0, scheduledDays: 5, learningStep: 0 } } }
  for (let i = 0; i < 30; i++) { put(ids[i], 'nl-en', 2); put(ids[30 + i], 'en-nl', 2); put(ids[60 + i], 'en-nl', 0) }
  for (const [nw, rv] of [[20, 10], [5, 20], [15, 0]]) {
    Object.assign(P.settings, { newPerDay: nw, maxReviews: rv, newIgnoreReviewLimit: true, burySiblings: true, autoReduceNew: true })
    await setProg(P); await page.goto(URL + '#/')
    const want = nw + (rv || 30)
    check(await total() === want && await extra() === want, `new ${nw}, reviews ${rv || 'no limit'}: ${await total()} Dutch to English and ${await extra()} English to Dutch`)
  }
  await setProg(q)
}

// the voice list arrives late (slow phone): the open section stays open
{
  const slow = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' }), pg = await slow.newPage()
  await pg.route('**/audio/index.json', async (r) => { await new Promise((x) => setTimeout(x, 1500)); await r.continue() })
  await pg.goto(URL + '#/settings'); await pg.click('summary:has-text("Account and sync")'); await pg.fill('[data-login-email]', 'me@exa')
  await pg.waitForSelector('summary:has-text("Downloads for offline")', { state: 'attached' })
  check(await pg.isVisible('[data-login-email]') && await pg.inputValue('[data-login-email]') === 'me@exa', 'voices loaded late: the open section and the typed email stay')
  await slow.close()
}
check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} check(s) failed` : 'all checks passed')
process.exit(failed ? 1 : 0)
