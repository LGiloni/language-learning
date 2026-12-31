// Account, sync, Azure scoring and the book library against a faked Supabase (no real server, no email sent).
// Usage: node tests/cloud.mjs <shot-dir>
import { chromium } from 'playwright-core'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'
const REF = 'lhgfcxvcrpkkvlccdirm'
const browser = await chromium.launch({ channel: 'msedge', args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block', permissions: ['microphone'] })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const prog = () => page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1') || 'null'))

// ---------- fake server ----------
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const exp = Math.floor(Date.now() / 1000) + 3600
const user = { id: '00000000-0000-0000-0000-000000000001', email: 'tester@example.com', aud: 'authenticated', role: 'authenticated' }
const jwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', exp })}.sig`
const tokenKey = `sb-${REF}-auth-token`
const sessionJson = JSON.stringify({ access_token: jwt, refresh_token: 'r', expires_in: 3600, expires_at: exp, token_type: 'bearer', user })

let allowed = true
let cloudRow = null // what the 'database' holds
const pushes = []
const pronCalls = []
let libRows = [] // the 'books' table
const libFiles = new Map() // storage: path -> bytes
let failUpload = false
const translateCalls = []
const ttsCalls = []
let ttsStatus = 200
const mp3 = (await import('node:fs')).readFileSync(new globalThis.URL('../public/audio/' + Object.values(JSON.parse((await import('node:fs')).readFileSync(new globalThis.URL('../public/audio/index.json', import.meta.url))))[0], import.meta.url))
await ctx.route(`https://${REF}.supabase.co/**`, async (route) => {
  const req = route.request(), u = new globalThis.URL(req.url())
  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' }
  const json = (body, status = 200) => route.fulfill({ status, headers: { ...cors, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors, body: '' })
  if (u.pathname === '/rest/v1/rpc/is_allowed') return json(allowed)
  if (u.pathname === '/rest/v1/progress' && req.method() === 'GET') return json(cloudRow ? [{ data: cloudRow }] : [])
  if (u.pathname === '/rest/v1/progress' && req.method() === 'POST') {
    const body = JSON.parse(req.postData())
    const row = Array.isArray(body) ? body[0] : body
    pushes.push(row); cloudRow = row.data
    return route.fulfill({ status: 201, headers: cors, body: '' })
  }
  if (u.pathname === '/rest/v1/books') {
    if (req.method() === 'GET') return json(libRows)
    if (req.method() === 'POST') { const b = JSON.parse(req.postData()); for (const r of [b].flat()) { libRows = libRows.filter((x) => x.id !== r.id); libRows.unshift({ added: new Date().toISOString(), ...r }) } return route.fulfill({ status: 201, headers: cors, body: '' }) }
    if (req.method() === 'DELETE') { const id = u.searchParams.get('id')?.replace(/^eq\./, ''); libRows = libRows.filter((x) => x.id !== id); return route.fulfill({ status: 204, headers: cors, body: '' }) }
  }
  if (u.pathname.startsWith('/storage/v1/object/books')) {
    const path = decodeURIComponent(u.pathname.slice('/storage/v1/object/books/'.length))
    if (req.method() === 'POST' || req.method() === 'PUT') {
      if (failUpload) { failUpload = false; return json({ statusCode: '500', error: 'offline', message: 'upload failed' }, 500) }
      libFiles.set(path, req.postDataBuffer()); return json({ Key: `books/${path}`, Id: path })
    }
    if (req.method() === 'GET') return libFiles.has(path) ? route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'application/octet-stream' }, body: libFiles.get(path) }) : json({ error: 'not found' }, 400)
    if (req.method() === 'DELETE') { for (const x of JSON.parse(req.postData()).prefixes) libFiles.delete(x); return json([]) }
  }
  if (u.pathname === '/functions/v1/tts') {
    ttsCalls.push(JSON.parse(req.postData()).text)
    if (ttsStatus !== 200) return json({ error: 'used up' }, ttsStatus)
    return route.fulfill({ status: 200, headers: { ...cors, 'Content-Type': 'audio/mpeg' }, body: mp3 })
  }
  if (u.pathname === '/functions/v1/translate') { const { texts } = JSON.parse(req.postData()); translateCalls.push(texts); return json({ en: texts.map((t) => `EN ${t}`) }) }
  if (u.pathname === '/auth/v1/otp') return json({})
  if (u.pathname === '/auth/v1/verify') return json({ ...JSON.parse(sessionJson), user })
  if (u.pathname === '/auth/v1/user') return json(user)
  if (u.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors, body: '' })
  if (u.pathname === '/functions/v1/pron') {
    const text = u.searchParams.get('text')
    pronCalls.push({ text, size: req.postDataBuffer()?.length ?? 0, auth: req.headers().authorization ?? '' })
    const ws = text.replace(/[.,!?]/g, '').split(/\s+/)
    return json({ status: 'Success', heard: text, score: 77, accuracy: 70, fluency: 90, completeness: 100,
      words: ws.map((w, i) => ({ word: w.toLowerCase(), accuracy: i === 0 ? 95 : 70, error: 'None', sounds: [...w].map(() => (i === 0 ? 95 : 70)) })) })
  }
  return json({ error: `not faked: ${req.method()} ${u.pathname}` }, 404)
})

// ---------- 1. signed out: the account section, sending a link, typing the code ----------
await page.goto(URL)
await page.evaluate(() => localStorage.clear())
await page.goto(URL + '#/settings')
await page.reload()
await page.click('summary:has-text("Account and sync")')
check(await page.locator('[data-act=cloud-link]').count() === 1, 'signed out: "Email me a sign-in link" shown')
await page.click('[data-act=cloud-link]')
await page.waitForTimeout(300)
check(await page.locator('[data-login-code]').count() === 0, 'no email typed: nothing sent')
await page.fill('[data-login-email]', 'tester@example.com')
await page.click('[data-act=cloud-link]')
await page.waitForSelector('[data-login-code]')
check(true, 'link sent, code field shown')
// the cloud already has a card from another device
cloudRow = { version: 1, cards: { 'huis|nl-en': { key: 'huis|nl-en', entryId: 'huis', dir: 'nl-en', fsrs: { reps: 4, lastReviewAt: '2026-12-20T10:00:00.000Z', dueAt: '2027-01-05T10:00:00.000Z', state: 2 } } },
  days: {}, log: [{ t: 1766224800000, key: 'huis|nl-en', grade: 3 }], settings: { newPerDay: 15 }, settingsAt: Date.now(), settingsVersion: 3 }
await page.fill('[data-login-code]', '12345678')
await page.click('[data-act=cloud-code]')
await page.waitForSelector('[data-test=sync]', { timeout: 10000 })
await page.waitForFunction(() => /synced/i.test(document.querySelector('[data-test=sync]')?.textContent ?? ''), null, { timeout: 10000 }).catch(async () => console.log('DEBUG', await page.locator('.sect-body').filter({ hasText: 'Signed in' }).textContent(), errors))
check((await page.locator('[data-test=account]').textContent()).includes('tester@example.com'), 'signed in with the code, email shown')
let p = await prog()
check(!!p.cards['huis|nl-en'], 'sync: card from the other device is now on this device')
check(p.settings.newPerDay === 15, 'sync: newer settings from the other device used')
check(pushes.length >= 1 && pushes.at(-1).user_id === user.id && !!pushes.at(-1).data.cards['huis|nl-en'], 'sync: merged progress sent to the cloud')
await page.screenshot({ path: `${out}/cloud-settings.png` })

// ---------- 2. a review here is synced (debounced), the remote card kept ----------
const before = pushes.length
await page.evaluate(() => { location.hash = '#/' })
await page.click('[data-act=study]')
await page.click('[data-act=reveal]')
await page.click('[data-grade="3"]')
await page.click('[data-act=home]').catch(() => {})
await page.evaluate(() => { location.hash = '#/settings' })
await page.click('summary:has-text("Account and sync")')
await page.click('[data-act=cloud-sync]')
await page.waitForTimeout(800)
p = await prog()
const last = pushes.at(-1)
check(pushes.length > before && Object.keys(last.data.cards).length >= 2 && last.data.logz.e.split(';').length > 2, 'Sync now: new review and the other device\'s card both in the cloud')

// ---------- 2b. delete all progress, then restore a backup: the backup stays, also after a sync ----------
{
  const backup = Buffer.from(JSON.stringify(last.data)), n = Object.keys(last.data.cards).length
  const yes = (d) => d.accept()
  const sync = async () => { const k = pushes.length; await page.click('[data-act=cloud-sync]'); for (let i = 0; i < 40 && pushes.length === k; i++) await page.waitForTimeout(100); await page.waitForTimeout(200) }
  page.on('dialog', yes)
  await page.evaluate(() => { location.hash = '#/' }); await page.evaluate(() => { location.hash = '#/settings' })
  await page.evaluate(() => document.querySelectorAll('details.sect').forEach((d) => { d.open = true }))
  await page.click('[data-act=reset]')
  await page.evaluate(() => document.querySelectorAll('details.sect').forEach((d) => { d.open = true }))
  await sync()
  check(Object.keys(pushes.at(-1).data.cards).length === 0, 'delete all progress: also gone from the cloud')
  await page.waitForTimeout(20)
  await page.setInputFiles('[data-import]', { name: 'backup.json', mimeType: 'application/json', buffer: backup })
  await page.waitForFunction(() => /restored/.test(document.querySelector('.toast:last-of-type')?.textContent ?? ''))
  await page.evaluate(() => document.querySelectorAll('details.sect').forEach((d) => { d.open = true }))
  await sync()
  check(Object.keys((await prog()).cards).length === n && Object.keys(pushes.at(-1).data.cards).length === n, `backup restored after that: all ${n} cards kept after a sync`)
  page.off('dialog', yes)
}

// ---------- 3. Azure scoring in Speak ----------
await page.evaluate(() => { location.hash = '#/speak/sound/g' })
await page.waitForSelector('.prow [data-mic]')
const target = await page.locator('.prow [data-mic]').first().getAttribute('data-mic')
await page.locator('.prow [data-mic]').first().click()
await page.waitForSelector('.practice:not([hidden])')
check((await page.locator('.practice .hint.small').textContent()).includes('Scored per word and sound'), 'practice sheet says Azure scoring is on')
await page.click('[data-p=check]')
await page.waitForTimeout(1500)
await page.click('[data-p=check]') // stop: sends what was recorded
await page.waitForSelector('.pscore', { timeout: 15000 })
check(pronCalls.length === 1 && pronCalls[0].text === target && pronCalls[0].size > 1000 && pronCalls[0].auth === `Bearer ${jwt}`, `recording sent for "${target}" with the sign-in token (${pronCalls[0]?.size} bytes)`)
check((await page.locator('.pscore').textContent()).startsWith('77%'), 'Azure score shown')
check(await page.locator('.ptarget .hit').count() >= 1, 'well-said word is green')
check(await page.locator('[data-p=mine]').count() === 1, '"Play mine" after a scored check')
p = await prog()
check((p.soundScores ?? []).length > 0, `per-sound scores saved (${(p.soundScores ?? []).length})`)
await page.screenshot({ path: `${out}/cloud-azure.png` })
await page.click('[data-p=close]')

// ---------- 3b. book library: import saves it there, another device gets it, delete everywhere ----------
const accept = (d) => d.accept()
page.on('dialog', accept)
const story = 'Hoofdstuk 1\n\nDe kat zit op de mat. Ze is blij.\n\nHoofdstuk 2\n\nDe hond loopt naar huis.'
await page.evaluate(() => { location.hash = '#/read' })
await page.setInputFiles('[data-book-file]', { name: 'Mijn boek.txt', mimeType: 'text/plain', buffer: Buffer.from(story) })
await page.waitForFunction(() => location.hash.startsWith('#/book/'))
const bookId = await page.evaluate(() => location.hash.split('/')[2])
await page.waitForFunction(() => /library/.test(document.querySelector('.toast')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
check(libRows.length === 1 && libRows[0].title === 'Mijn boek' && libRows[0].id === bookId && libFiles.has(`${user.id}/${bookId}`), 'import: book saved to the library (table row + file in your own folder)')
// another device: nothing local
const wipe = () => page.evaluate(() => new Promise((r) => { const q = indexedDB.open('dutch-books', 1); q.onsuccess = () => { const t = q.result.transaction(['books', 'meta'], 'readwrite'); t.objectStore('books').clear(); t.objectStore('meta').clear(); t.oncomplete = () => r() } }))
await wipe()
// "New words from" lists the library book too, and choosing it fetches it
await page.evaluate(() => { location.hash = '#/' }); await page.waitForSelector('[data-act=pick]')
await page.click('[data-act=pick]')
await page.click(`[data-from="b:${bookId}"]`, { timeout: 8000 })
await page.waitForFunction(() => !document.querySelector('.pick'), null, { timeout: 8000 })
const nbk = await page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1')).settings.newBook)
check(nbk?.name === 'Mijn boek' && nbk.ids.length > 3 && (await page.textContent('[data-test=src]')) === 'Mijn boek', `New words from a library book: fetched and chosen (${nbk?.ids.length} words)`)
await page.click('[data-act=pick]'); await page.click('[data-from=""]'); await page.waitForFunction(() => !document.querySelector('.pick'))
await wipe()
await page.evaluate(() => { location.hash = '#/' })
await page.evaluate(() => { location.hash = '#/read' })
await page.waitForSelector(`[data-lib="${bookId}"]`, { timeout: 8000 })
check((await page.locator(`[data-lib="${bookId}"]`).textContent()).includes('Mijn boek'), 'other device: book listed under "In your library"')
await page.screenshot({ path: `${out}/cloud-library.png` })
await page.click(`[data-lib="${bookId}"] [data-act=lib-get]`)
await page.waitForFunction((id) => location.hash === `#/book/${id}`, bookId, { timeout: 8000 })
await page.waitForSelector('.trow')
check((await page.locator('main').textContent()).includes('Hoofdstuk 2'), 'Get: the book downloaded, chapters there')
await page.click('[data-act=book-del]')
await page.waitForFunction(() => location.hash === '#/read')
await page.waitForTimeout(300)
check(libRows.length === 0 && libFiles.size === 0, 'delete, both dialogs yes: gone from the device and the library')
// upload fails at import: the book stays here, Read offers to save it later
failUpload = true
await page.setInputFiles('[data-book-file]', { name: 'Tweede.txt', mimeType: 'text/plain', buffer: Buffer.from('De giraffe danst op het dak.') })
await page.waitForFunction(() => location.hash.startsWith('#/book/'))
await page.waitForTimeout(300)
check(libRows.length === 0, 'upload failed: not in the library')
await page.evaluate(() => { location.hash = '#/read' })
await page.waitForSelector('[data-test=lib-unsaved]', { timeout: 8000 })
await page.click('[data-act=lib-save]')
await page.waitForFunction(() => !document.querySelector('[data-test=lib-unsaved]'), null, { timeout: 8000 }).catch(() => {})
check(libRows.length === 1 && libRows[0].title === 'Tweede' && libFiles.size === 1, '"Save to library" uploads it afterwards')
// English for a book chapter: translated once, kept, and saved to the library again
await page.click('.trow:has-text("Tweede")').catch(async () => { await page.evaluate(() => { location.hash = '#/read' }); await page.click('.trow:has-text("Tweede")') })
await page.waitForSelector('.tlist .trow')
await page.locator('.tlist .trow').first().click()
await page.waitForSelector('.prose')
const filesBefore = libFiles.get([...libFiles.keys()][0]).length
await page.click('[data-act=read-en]')
await page.waitForSelector('.ps-en:has-text("EN De giraffe danst op het dak.")', { timeout: 8000 })
check(translateCalls.length === 1 && translateCalls[0][0] === 'De giraffe danst op het dak.', 'English on in a book: the chapter is translated through the server')
await page.waitForTimeout(500)
check(libFiles.get([...libFiles.keys()][0]).length !== filesBefore, 'the book with its English saved to the library again')
await page.reload(); await page.waitForSelector('.ps-en:has-text("EN De giraffe danst op het dak.")')
check(translateCalls.length === 1, 'opened again: the English is kept, not translated again')
await page.click('[data-act=read-en]')
// a book sentence has no recording: Fenna's voice from the server, kept for next time
await page.waitForSelector('.prose:not(.with-en)'); await page.waitForTimeout(300)
await page.locator('[data-ps="0"]').dispatchEvent('click')
await page.click('.sheet-sent [data-say]')
const ttsKept = () => page.evaluate(async () => (await (await caches.open('tts')).keys()).length)
for (let k = 0; k < 40 && (await ttsKept()) < 1; k++) await page.waitForTimeout(200)
check(ttsCalls.length === 1 && ttsCalls[0] === 'De giraffe danst op het dak.' && await ttsKept() === 1, 'book sentence: voice made by the server and kept')
await page.waitForTimeout(400)
await page.click('.sheet-sent [data-say]')
await page.waitForTimeout(600)
check(ttsCalls.length === 1, 'played again: from the kept voice, no new request')
await page.click('[data-act=sheet-close]')
ttsStatus = 429
await page.locator('.w', { hasText: /^giraffe$/ }).first().click()
await page.click('.sheet-in .word [data-say]')
await page.waitForTimeout(800)
check(ttsCalls.length === 2 && errors.length === 0, "month's share used up: falls back to the phone voice, no error")
await page.click('[data-act=sheet-close]')
page.off('dialog', accept)

// ---------- 4. not approved: no sync, no Azure; sign out ----------
allowed = false
await page.evaluate(() => { location.hash = '#/settings' })
await page.reload()
await page.waitForSelector('.warn:has-text("not approved")', { timeout: 10000, state: 'attached' })
await page.evaluate(() => document.querySelectorAll('details.sect').forEach((d) => (d.open = true)))
check(true, 'not approved: warning shown')
page.once('dialog', (d) => d.accept())
await page.click('[data-act=cloud-out]')
await page.waitForSelector('[data-act=cloud-link]')
check(await page.evaluate((k) => !localStorage.getItem(k), tokenKey), 'signed out: sign-in removed from this device')
check(!!(await prog()).cards['huis|nl-en'], 'signed out: progress stays on the device')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
