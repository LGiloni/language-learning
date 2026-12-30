// Book import: a small .epub and a .txt made here, chapters, meanings (pack, Wiktionary, none), names,
// kept after reload, continue reading, delete. Usage: node tests/books.mjs <shot-dir>
import { chromium } from 'playwright-core'
import { deflateRawSync } from 'node:zlib'
const out = process.argv[2] || '.'
const URL = process.env.APP_URL || 'http://localhost:4173/'

// ---- a tiny zip writer, for the test .epub ----
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function zip(files) {
  const locals = [], centrals = []
  let off = 0
  for (const [name, text, store] of files) {
    const raw = Buffer.from(text, 'utf8'), data = store ? raw : deflateRawSync(raw), nm = Buffer.from(name)
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(store ? 0 : 8, 8)
    h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26)
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(store ? 0 : 8, 10)
    c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42)
    locals.push(h, nm, data); centrals.push(c, nm); off += 30 + nm.length + data.length
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22)
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16)
  return Buffer.concat([...locals, cd, e])
}
const xhtml = (title, ps) => `<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head><body>${title ? `<h1>${title}</h1>` : ''}${ps.map((p) => `<p>${p}</p>`).join('')}</body></html>`
const epub = zip([
  ['mimetype', 'application/epub+zip', true],
  ['META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
  ['OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Testboek</dc:title><dc:creator>Een Schrijver</dc:creator></metadata>
    <manifest><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="text/hoofdstuk%201.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/h2.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/></manifest>
    <spine><itemref idref="cover"/><itemref idref="c1"/><itemref idref="c2"/></spine></package>`],
  ['OEBPS/cover.xhtml', xhtml('', [])],
  ['OEBPS/style.css', 'p { margin: 0 }'],
  ['OEBPS/text/hoofdstuk 1.xhtml', xhtml('Het begin', ['Daniel woont in een klein huis. De huizen in de straat zijn mooi.', 'Hij draagt een grote lantaarn, bijv. op zondag. Dat is blorpig!', '"Kom binnen!" riep Daniel.'])],
  ['OEBPS/text/h2.xhtml', xhtml('Het einde', ['Het boek is uit. Dank je wel.'])],
])
const txt = 'Een tekst\n\nHoofdstuk 1\n\nIk heb een kat. De kat is zwart.\n\nHoofdstuk 2\n\nHet regent vandaag.\n'

const browser = await chromium.launch({ channel: 'msedge' })
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, serviceWorkers: 'block' })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
let failed = 0
const check = (ok, msg) => { console.log(ok ? 'ok  ' : 'FAIL', msg); if (!ok) failed++ }
const tap = async (word) => { await page.locator('.w', { hasText: new RegExp(`^${word}$`) }).first().click(); await page.waitForSelector('[data-sheet]:not([hidden])'); return page.locator('.sheet-in').textContent() }
const close = () => page.click('[data-act=sheet-close]')

await page.goto(URL)
await page.evaluate(async () => { localStorage.clear(); localStorage.setItem('dutch.readView', 'lines'); await new Promise((r) => { const q = indexedDB.deleteDatabase('dutch-books'); q.onsuccess = q.onerror = q.onblocked = r }) })
await page.goto(URL + '#/read')
await page.reload()
await page.waitForFunction(() => /No books yet/.test(document.querySelector('[data-books]')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
check((await page.locator('[data-books]').textContent()).includes('No books yet'), 'no books at first')

// import the .epub
await page.setInputFiles('[data-book-file]', { name: 'test.epub', mimeType: 'application/epub+zip', buffer: epub })
await page.waitForURL(/#\/book\/b/)
await page.waitForSelector('.tlist .trow')
const chs = await page.locator('.tlist .trow b').allTextContents()
check(chs.join('|') === 'Het begin|Het einde', `chapters from the spine, empty cover skipped (${chs.join(', ')})`)
check((await page.locator('.study-top b').textContent()) === 'Testboek' && (await page.locator('.sub').textContent()).includes('Een Schrijver'), 'title and author from the book')
await page.screenshot({ path: `${out}/book.png` })

// chapter 1
await page.click('.tlist .trow >> nth=0')
await page.waitForSelector('[data-text=book]')
const sents = await page.locator('.sent .nl').allTextContents()
check(sents.length === 5 && sents[2] === 'Hij draagt een grote lantaarn, bijv. op zondag.', `sentences split, "bijv." kept inside (${sents.length})`)
check(sents[4] === '"Kom binnen!" riep Daniel.', 'quote with "riep" stays one sentence')
check(await page.locator('.sent .w', { hasText: /^Daniel$/ }).count() === 0, 'name "Daniel" is not looked up')
check(await page.locator('.entoggle').count() === 0, 'no EN button (no translation in a book)')
let sh = await tap('huizen')
check(sh.includes('huis') && sh.includes('is a form of') && (await page.locator('[data-act=queue]').count()) === 1, 'pack word "huizen" -> huis, with "Study this word next"')
await close()
sh = await tap('lantaarn')
check(/lantern|lamp/.test(sh) && sh.includes('Wiktionary'), `dictionary word "lantaarn": ${sh.replace(/\s+/g, " ").trim().slice(0, 40)}`)
await close()
sh = await tap('blorpig')
check(sh.includes('No meaning found') && sh.includes('Look it up'), 'unknown word: no meaning, link to look it up')
await close()
await page.screenshot({ path: `${out}/book-chapter.png` })

// next chapter, then the book page offers to continue
await page.click('text=Next chapter')
await page.waitForFunction(() => location.hash.endsWith('/1'))
await page.waitForSelector('.sent')
sh = await tap('Dank je wel')
check(sh.includes('thank'), 'pack phrase "Dank je wel" linked as one')
await close()

// kept after reload
await page.reload()
await page.waitForSelector('.sent')
await page.click('.study-top .close')
await page.waitForSelector('a.btn.primary')
check((await page.locator('a.btn.primary').textContent()).includes('Continue: Het einde'), 'book kept after reload, "Continue" goes to the last chapter')

// words in this book
await page.click('[data-test=book-words]')
await page.waitForSelector('[data-test=bw-pack]')
check(/you know 0%/.test(await page.locator('[data-test=bw-sum]').textContent()), 'word list: 0% known at first')
const huis = page.locator('[data-test=bw-pack] .wrow', { hasText: /\bhuis\b/ })
check((await huis.textContent()).includes('2× in the book'), 'huis and huizen counted together: 2×')
check((await page.locator('[data-test=bw-dict]').textContent()).includes('lantaarn'), 'lantaarn listed as not in the pack')
check(!(await page.locator('[data-test=bw-pack], [data-test=bw-dict]').allTextContents()).join(' ').includes('Daniel'), 'names left out')
await huis.locator('[data-act=bw-q]').click()
check((await huis.textContent()).includes('next ✓') && (await page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1')).queued.length)) === 1, 'Study next: queued')
const nTodo = await page.locator('[data-test=bw-pack] .wrow').count()
await page.click('[data-test=bw-top]')
await page.waitForSelector('.toast')
const q = await page.evaluate(() => JSON.parse(localStorage.getItem('dutch.progress.v1')).queued.length)
check(q === Math.min(20, nTodo) && (await page.locator('[data-act=bw-q]').count()) === Math.max(0, nTodo - 20), `top words queued (${q})`)
await page.screenshot({ path: `${out}/book-words.png` })
await page.click('.study-top .close')
await page.waitForSelector('[data-test=book-words]')

// .txt import
await page.goto(URL + '#/read')
await page.setInputFiles('[data-book-file]', { name: 'Kat en regen.txt', mimeType: 'text/plain', buffer: Buffer.from(txt) })
await page.waitForURL(/#\/book\/b/)
await page.waitForSelector('.tlist .trow')
const tch = await page.locator('.tlist .trow b').allTextContents()
check(tch.join('|') === 'Part 1|Hoofdstuk 1|Hoofdstuk 2' && (await page.locator('.study-top b').textContent()) === 'Kat en regen', `.txt split at "Hoofdstuk" (${tch.join(', ')})`)

// Reading / To read / Finished: the first book was opened (Reading), this one not yet (To read)
const toList = async () => { await page.evaluate(() => { location.hash = '#/' }); await page.evaluate(() => { location.hash = '#/read' }); await page.waitForSelector('[data-bgroup]') }
const groups = () => page.$$eval('[data-bgroup]', (ds) => ds.map((d) => `${d.dataset.bgroup}${d.open ? '+' : '-'}${[...d.querySelectorAll('.trow b')].map((b) => b.textContent).join('/')}`).join(' | '))
const catUrl = page.url()
check((await page.textContent('[data-test=book-state] .on')) === 'To read', 'a new book is To read')
await toList()
check(await groups() === 'reading+Testboek | todo-Kat en regen', `groups: ${await groups()}`)
await page.screenshot({ path: `${out}/books-groups.png` })
await page.click('[data-bgroup=todo] summary')
await toList()
check((await groups()).includes('todo+'), 'an opened group stays open')
await page.click('[data-bgroup=todo] .trow'); await page.waitForSelector('.tlist .trow')
await page.click('.tlist .trow >> nth=2')
await page.waitForSelector('[data-act=book-done]')
await toList()
check((await groups()).startsWith('reading+') && (await groups()).includes('Kat en regen') && !(await groups()).includes('todo'), `opening a chapter: Reading (${await groups()})`)
await page.goto(catUrl + '/2'); await page.click('[data-act=book-done]'); await page.waitForSelector('[data-bgroup=done]')
check(await groups() === 'reading+Testboek | done-Kat en regen', `finished on the last chapter: ${await groups()}`)
await page.goto(catUrl); await page.waitForSelector('[data-test=book-state]')
await page.click('[data-act=book-state][data-s=todo]')
await toList()
check((await groups()).includes('todo+Kat en regen'), 'moved back to To read by hand')
await page.goto(catUrl); await page.waitForSelector('[data-act=book-del]')

// delete
page.once('dialog', (d) => d.accept())
await page.click('[data-act=book-del]')
await page.waitForURL(/#\/read$/)
await page.waitForFunction(() => !document.querySelector('[data-books]')?.textContent?.includes('…'))
const left = await page.locator('[data-books] .trow').count()
check(left === 1, `deleted: ${left} book left`)

// a file that is not a book
await page.setInputFiles('[data-book-file]', { name: 'broken.epub', mimeType: 'application/epub+zip', buffer: Buffer.from('not a zip') })
await page.waitForSelector('.toast:has-text("Could not open")')
check(true, 'a broken file gives a message, no crash')

check(errors.length === 0, `no page errors ${errors.join(' | ')}`)
await browser.close()
console.log(failed ? `${failed} FAILED` : 'all passed')
process.exit(failed ? 1 : 0)
