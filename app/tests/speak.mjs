// Speak tab: sounds, a lesson, scores per sound, read aloud step by step, no mic on study cards by default.
// Usage: node tests/speak.mjs <shot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', permissions: ['microphone'] })
const page = await ctx.newPage()
await page.addInitScript(() => {
  HTMLMediaElement.prototype.play = function () { setTimeout(() => this.onended?.(), 30); return Promise.resolve() }
  speechSynthesis.speak = (u) => setTimeout(() => u.onend?.(), 30)
  window.__heard = ['hallo']
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { setTimeout(() => { this.onresult?.({ results: [window.__heard.map((t) => ({ transcript: t }))] }); this.onend?.() }, 100) }
    stop() {} abort() {}
  }
})
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const prog = () => page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1') || 'null'))
const setProg = (p) => page.evaluate((p) => localStorage.setItem('dutch.progress.v1', JSON.stringify(p)), p)

// an older saved progress with the mic on: the update turns the study-card mic off once
await page.goto(URL)
await page.evaluate(() => localStorage.clear())
await setProg({ version: 1, cards: {}, days: {}, log: [], settings: { practiceMic: true }, settingsVersion: 2 })
await page.reload()
await page.click('[data-act=study]')
check(await page.locator('.front [data-mic]').count() === 0, 'study cards: no mic by default (old setting updated)')
let p = await prog()
check(p.settings.practiceMic === false && p.settingsVersion === 3, 'saved setting moved to off, version 3')

// the Speak tab
await page.goto(URL + '#/speak')
await page.waitForSelector('[data-mysounds]')
check(await page.locator('nav.tabs a').count() === 5 && (await page.locator('nav.tabs a.on').textContent()) === 'Speak', 'Speak tab in the bar')
check((await page.locator('[data-mysounds]').textContent()).includes('Check me'), 'My sounds: explains how to fill it')
const lessons = await page.locator('a[href^="#/speak/sound/"]').count()
check(lessons === 21, `${lessons} sound lessons`)
check(await page.locator('a[href^="#/speak/read/"]').count() === 22, 'every text can be read aloud')
await page.screenshot({ path: `${out}/speak.png`, fullPage: true })

// a lesson: ui
await page.click('a[href="#/speak/sound/ui"]')
await page.waitForSelector('.tip')
check((await page.locator('.tip').textContent()).includes('glide'), 'ui lesson shows how to say it')
const words = await page.locator('h2:has-text("Words") + section .prow b').allTextContents()
check(words.length >= 5 && words.every((w) => w.includes('ui')), `practice words all have ui (${words.slice(0, 5).join(', ')})`)
check(await page.locator('h2:has-text("Pairs") + section .prow').count() === 4, 'two word pairs (tuin/toen, huid/hoed)')
await page.screenshot({ path: `${out}/speak-ui.png`, fullPage: true })

// check "huis", heard "hoes": counts against ui
const huis = page.locator('.prow', { has: page.locator('b', { hasText: /^huis$/ }) }).first()
await huis.locator('[data-mic]').click()
await page.evaluate(() => (window.__heard = ['hoes']))
await page.click('[data-p=check]')
await page.waitForSelector('.pscore')
p = await prog()
check(p.speech?.some(([w, ok]) => w === 'huis' && !ok) && p.spoken?.huis === 0, 'missed "huis" saved for the sound scores')
await page.click('[data-p=close]')
check(await huis.locator('.score.low').count() === 1, 'the word shows its last score')

// many checks: ui weak, the rest fine -> ui first in My sounds
p = await prog()
p.speech = [...Array(6)].flatMap(() => [['huis', false], ['uit', false], ['buiten', true], ['goed', true], ['boek', true], ['maan', true], ['man', true]])
await setProg(p)
await page.goto(URL + '#/speak')
await page.reload()
const first = await page.locator('.srow b').first().textContent()
check(first === 'ui', `My sounds: weakest first (${first})`)
await page.screenshot({ path: `${out}/speak-mysounds.png` })

// read aloud, step by step
await page.goto(URL + '#/speak/read/cafe')
await page.click('[data-act=aloud]')
await page.waitForSelector('.practice:not([hidden])')
check((await page.locator('.ptarget').textContent()) === 'Goedemiddag! Wat wilt u drinken?', 'read aloud starts at the first sentence')
await page.evaluate(() => (window.__heard = ['goedemiddag wat wilt u drinken']))
await page.click('[data-p=check]')
await page.waitForSelector('.pscore')
check((await page.locator('.pscore').textContent()).startsWith('100%'), 'sentence scored 100%')
await page.click('[data-p=next]')
await page.waitForSelector('.practice:not([hidden])')
check((await page.locator('.ptarget').textContent()).startsWith('Ik wil graag een koffie'), 'Next goes to sentence 2')
await page.click('[data-p=close]')
check(await page.locator('.prow').first().locator('.score.good').count() === 1, 'sentence 1 shows 100% in the list')
await page.goto(URL + '#/speak')
check((await page.locator('a[href="#/speak/read/cafe"]').textContent()).includes('1 of 12'), 'text list: 1 of 12 sentences said')

// the setting brings the mic back on study cards
p = await prog(); p.settings.practiceMic = true; await setProg(p)
await page.goto(URL + '#/'); await page.reload()
await page.click('[data-act=study]')
check(await page.locator('.front [data-mic]').count() === 1, 'setting on: mic on study cards')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
