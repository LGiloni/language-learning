// Offline use, report-a-mistake and the 95% retention update. Usage: node tests/offline.mjs <shot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const browser = await chromium.launch({ channel: 'msedge' })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const prog = () => page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1') || 'null'))

// old saved settings with 90% retention are moved to 95% once
await page.goto(URL)
await page.evaluate(() => { localStorage.clear(); localStorage.setItem('dutch.progress.v1', JSON.stringify({ version: 1, cards: {}, days: {}, log: [], settings: { desiredRetention: 0.9, newPerDay: 12 } })) })
await page.reload()
await page.click('[data-act=study]')
await page.click('[data-act=reveal]')
await page.click('.grade.g3')
let p = await prog()
check(p.settings.desiredRetention === 0.95 && p.settings.newPerDay === 12 && p.settingsVersion === 4, 'saved settings updated to 95%, other settings kept')

// merged words: progress on 'het-article' and 'zijn-his' moves to 'het' and 'zijn'
const card = (id, reps) => ({ key: `${id}|nl-en`, entryId: id, dir: 'nl-en', fsrs: { stability: 3, stabilityFast: 3, difficulty: 5, state: 2, scheduleStatus: 'review', dueAt: new Date(Date.now() + 86400e3).toISOString(), lastReviewAt: new Date().toISOString(), cardId: id, reps, lapses: 0, scheduledDays: 1, learningStep: 0 } })
await page.evaluate((cs) => { const p = JSON.parse(localStorage.getItem('dutch.progress.v1')); for (const c of cs) p.cards[c.key] = c; localStorage.setItem('dutch.progress.v1', JSON.stringify(p)) },
  [card('het-article', 2), card('het-pronoun', 5), card('zijn-his', 1), card('weer-weather', 3), card('dag-day', 2)])
await page.goto(URL)
await page.reload()
await page.click('[data-act=study]')
p = await prog()
check(p.cards['het|nl-en']?.fsrs.reps === 5 && p.cards['zijn|nl-en']?.entryId === 'zijn' && !p.cards['het-article|nl-en'] && !p.cards['zijn-his|nl-en'] && p.cards['weer|nl-en'] && p.cards['dag|nl-en'] && !p.cards['dag-day|nl-en'], 'old het/zijn/weer/dag cards merged, most practised one kept')

// report a mistake
page.once('dialog', (d) => d.accept('example sounds odd'))
await page.click('[data-act=reveal]')
await page.click('[data-act=flag]')
await page.waitForSelector('.toast')
p = await prog()
check(Object.values(p.flags).includes('example sounds odd'), 'report saved with the message')
await page.screenshot({ path: `${out}/o1-reported.png` })
await page.goto(URL + '#/words')
await page.click('[data-filter=flagged]')
check(await page.locator('.wrow').count() === 1, 'Words → Reported lists it')
await page.screenshot({ path: `${out}/o2-reported-list.png` })

// offline: the service worker keeps the app working without internet
await page.goto(URL)
await page.evaluate(() => navigator.serviceWorker.ready)
await page.reload()
check(await page.evaluate(() => !!navigator.serviceWorker.controller), 'offline worker is active')
await ctx.setOffline(true)
await page.reload()
check(await page.isVisible('[data-test=total]'), 'app opens with no internet')
await page.click('[data-act=study]')
await page.click('[data-act=reveal]')
await page.click('.grade.g3')
check(await page.isVisible('.flash') || await page.isVisible('.done'), 'can study offline')
await page.screenshot({ path: `${out}/o3-offline.png` })
await ctx.setOffline(false)
const man = await page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json())
check(man.icons?.length >= 2 && man.display === 'standalone', 'install manifest with icons')

// English->Dutch card: a cue tells same-English words apart, the back lists the others
await page.evaluate((c) => { localStorage.setItem('dutch.progress.v1', JSON.stringify({ version: 1, settingsVersion: 2, cards: { [c.key]: c }, days: {}, log: [], settings: { newPerDay: 0 } })) },
  { ...card('u', 3), key: 'u|en-nl', dir: 'en-nl', fsrs: { ...card('u', 3).fsrs, dueAt: new Date(Date.now() - 86400e3).toISOString(), lastReviewAt: new Date(Date.now() - 3 * 86400e3).toISOString() } })
await page.goto(URL)
await page.reload()
await page.click('[data-act=extra]'); await page.click('[data-act=study]')
check((await page.textContent('.cue'))?.includes('formal'), 'English->Dutch card for "u" shows the cue (formal)')
await page.click('[data-act=reveal]')
const others = await page.textContent('.others')
check(others.includes('jij') && others.includes('je'), `back lists other words for "you": ${others}`)
await page.screenshot({ path: `${out}/o4-cue.png` })

// voices for offline: nothing downloads until asked; the button fills the bar; then they play offline
await page.goto(URL + '#/settings')
await page.reload()
await page.waitForTimeout(3000)
const cached = () => page.evaluate(async () => (await (await caches.open('audio')).keys()).length)
check(await cached() < 50, `voices not downloaded by themselves (${await cached()})`)
await page.click('summary:has-text("Downloads for offline")')
const row = (id) => `.dl-pack[data-pack="${id}"]`
const rowText = (id) => page.textContent(`${row(id)} [data-dl-text]`)
await page.waitForFunction(() => /^\d+ MB$/.test(document.querySelector('.dl-pack[data-pack="A1"] [data-dl-text]')?.textContent ?? ''))
const packs = await page.$$eval('.dl-pack', (rs) => rs.map((r) => r.dataset.pack))
check(packs.join(',') === 'A1,A2,B1,B2,Harry Potter,read,all', `download packs: ${packs.join(', ')}`)
// one pack: A1 only
await page.click(`${row('A1')} [data-act=dl-voices]`)
await page.waitForFunction(() => document.querySelector('.dl-pack[data-pack="A1"] [data-act=dl-voices]')?.textContent === 'Stop')
check(await page.isDisabled(`${row('B1')} [data-act=dl-voices]`), 'other packs wait while one downloads')
await page.waitForFunction(() => /^✓/.test(document.querySelector('.dl-pack[data-pack="A1"] [data-dl-text]')?.textContent ?? ''), null, { timeout: 240000 })
const a1 = await page.$eval(`${row('A1')} [data-dl-bar]`, (b) => b.max)
check(a1 > 700 && !/^✓/.test(await rowText('B1')) && !/^✓/.test(await rowText('all')), `A1 pack saved (${a1} voices), B1 and the rest not`)
// everything
await page.click(`${row('all')} [data-act=dl-voices]`)
await page.waitForFunction(() => { const b = document.querySelector('.dl-pack[data-pack="all"] [data-dl-bar]'); return b && b.value > 0 && b.value < b.max }, null, { timeout: 20000 })
check(true, 'download running, progress bar moving')
await page.waitForFunction(() => /^✓/.test(document.querySelector('.dl-pack[data-pack="all"] [data-dl-text]')?.textContent ?? ''), null, { timeout: 480000 }).catch(async (e) => { console.log('DL TEXT', await rowText('all'), await cached()); throw e })
const total = await page.evaluate(async () => new Set(Object.values(await (await fetch('audio/index.json')).json())).size)
check(await cached() === total && /^✓/.test(await rowText('B1')) && /^✓/.test(await rowText('read')), `all ${total} voices saved, every pack full`)
await page.screenshot({ path: `${out}/o5-downloads.png`, fullPage: true })
await ctx.setOffline(true)
const plays = await page.evaluate(async () => { const f = Object.values(await (await fetch('audio/index.json')).json())[7]; const r = await fetch('audio/' + f); return r.ok && (await r.blob()).size > 1000 })
check(plays, 'a voice file loads offline')
await ctx.setOffline(false)
// remove one pack, then all
page.once('dialog', (d) => d.accept())
await page.click(`${row('A1')} [data-act=dl-remove]`)
await page.waitForFunction(() => /^\d+ MB$/.test(document.querySelector('.dl-pack[data-pack="A1"] [data-dl-text]')?.textContent ?? ''))
check(await cached() === total - a1 && /^✓/.test(await rowText('B1')), 'Remove on A1 deletes only its voices')
page.once('dialog', (d) => d.accept())
await page.click(`${row('all')} [data-act=dl-remove]`)
await page.waitForFunction(() => /^\d+ MB$/.test(document.querySelector('.dl-pack[data-pack="all"] [data-dl-text]')?.textContent ?? ''))
check(await cached() === 0, 'Remove on Everything deletes all saved voices')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} check(s) failed` : 'all checks passed')
process.exit(failed ? 1 : 0)
