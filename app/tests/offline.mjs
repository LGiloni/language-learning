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
check(p.settings.desiredRetention === 0.95 && p.settings.newPerDay === 12 && p.settingsVersion === 2, 'saved settings updated to 95%, other settings kept')

// merged words: progress on 'het-article' and 'zijn-his' moves to 'het' and 'zijn'
const card = (id, reps) => ({ key: `${id}|nl-en`, entryId: id, dir: 'nl-en', fsrs: { stability: 3, stabilityFast: 3, difficulty: 5, state: 2, scheduleStatus: 'review', dueAt: new Date(Date.now() + 86400e3).toISOString(), lastReviewAt: new Date().toISOString(), cardId: id, reps, lapses: 0, scheduledDays: 1, learningStep: 0 } })
await page.evaluate((cs) => { const p = JSON.parse(localStorage.getItem('dutch.progress.v1')); for (const c of cs) p.cards[c.key] = c; localStorage.setItem('dutch.progress.v1', JSON.stringify(p)) },
  [card('het-article', 2), card('het-pronoun', 5), card('zijn-his', 1)])
await page.goto(URL)
await page.reload()
await page.click('[data-act=study]')
p = await prog()
check(p.cards['het|nl-en']?.fsrs.reps === 5 && p.cards['zijn|nl-en']?.entryId === 'zijn' && !p.cards['het-article|nl-en'] && !p.cards['zijn-his|nl-en'], 'old het/zijn cards merged, most practised one kept')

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

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} check(s) failed` : 'all checks passed')
process.exit(failed ? 1 : 0)
