// Books you import yourself (.epub or .txt), kept on the device. Signed in, they are also kept in your
// private library (cloud.ts), so other devices can get them; never on the public site.
// The book is split into chapters and sentences and kept in IndexedDB. Words get meanings from the app pack
// first, then from a small Wiktionary dictionary (data/dict.json, loaded only when a book is opened).
import type { Entry } from './types'

/** s: the sentences; p: where paragraphs start (sentence index; books imported before it was kept have none) */
export interface Chapter { title: string; s: string[]; p?: number[]; en?: string[] } // en: English per sentence, once translated
export interface Book { id: string; title: string; author: string; chapters: Chapter[] }
export interface BookMeta { id: string; title: string; author: string; chapters: string[]; sentences: number; added: number; last?: number
  /** pack words in the book, most common first [entry id, times], and all its words; v: the pack it was counted with */
  words?: { v: string; n: [string, number][]; total: number } }
type Link = [number, number, string]

// ---------- zip (an .epub is a zip file) ----------
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function unzip(buf: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const v = new DataView(buf), u8 = new Uint8Array(buf), out = new Map<string, Uint8Array>()
  let eocd = -1
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('not a zip file')
  const n = v.getUint16(eocd + 10, true)
  let p = v.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  for (let k = 0; k < n; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true)
    const nl = v.getUint16(p + 28, true), el = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true)
    const local = v.getUint32(p + 42, true)
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nl))
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
    const raw = u8.subarray(start, start + size)
    if (!name.endsWith('/')) out.set(name, method === 8 ? await inflate(raw) : raw.slice())
    p += 46 + nl + el + cl
  }
  return out
}

// ---------- sentences ----------
const ABBR = /(?:^|\s)(bijv|bv|dhr|mevr|mr|dr|drs|ir|prof|enz|etc|ca|jl|st|blz|nr|zgn|resp|evt|incl|ong|o\.a|d\.w\.z|m\.a\.w|i\.p\.v|t\.o\.v|z\.s\.m|a\.s)\.$/i
export function splitSentences(par: string): string[] {
  const t = par.replace(/\s+/g, ' ').trim()
  if (!t) return []
  const pieces = t.match(/[^.!?…]+(?:[.!?…]+["'”’»)\]]*|$)/g) ?? [t]
  const out: string[] = []
  for (const raw of pieces) {
    const p = raw.trim()
    if (!p) continue
    const prev = out[out.length - 1]
    // glue back: after an abbreviation, or when the next piece starts small ('Kom!' riep hij.)
    if (prev && (ABBR.test(prev) || /^[a-zà-ÿ,;:)]/.test(p) || /^["'”’»]?$/.test(p))) out[out.length - 1] = `${prev} ${p}`
    else out.push(p)
  }
  return out
}

const BLOCK = 'p,h1,h2,h3,h4,h5,h6,li,div,blockquote,dd,dt,pre'
function htmlParagraphs(doc: Document): { title: string; pars: string[] } {
  const body = doc.body ?? doc.documentElement
  const heads = [...body.querySelectorAll('h1,h2,h3')].map((h) => h.textContent!.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const pars: string[] = []
  for (const el of body.querySelectorAll(BLOCK)) {
    if (el.querySelector(BLOCK)) continue // only the innermost blocks
    if (/^h[1-3]$/i.test(el.tagName) && el.textContent!.trim() === heads[0]) continue // the chapter title
    const t = el.textContent!.replace(/\s+/g, ' ').trim()
    if (t) pars.push(t)
  }
  if (!pars.length && body.textContent) pars.push(...body.textContent.split(/\n\s*\n/))
  return { title: heads[0] ?? '', pars }
}

const MAX = 300 // a very long chapter is split into parts of about this many sentences
function addChapter(chs: Chapter[], title: string, pars: string[][]): void {
  pars = pars.filter((x) => x.length)
  const n = pars.reduce((a, x) => a + x.length, 0)
  if (!n) return
  const parts = n <= MAX * 1.3 ? 1 : Math.ceil(n / MAX), size = n / parts
  const out: Chapter[] = []
  let cur: Chapter = { title, s: [], p: [] }
  for (const par of pars) { // a long chapter is cut at a paragraph end
    if (cur.s.length >= size && out.length < parts - 1) { out.push(cur); cur = { title, s: [], p: [] } }
    cur.p!.push(cur.s.length)
    cur.s.push(...par)
  }
  out.push(cur)
  if (out.length > 1) out.forEach((c, k) => (c.title = `${title} (${k + 1}/${out.length})`))
  chs.push(...out)
}

function resolve(base: string, href: string): string {
  try { href = decodeURIComponent(href.split('#')[0]) } catch { href = href.split('#')[0] } // a loose % in a file name
  const parts = (base.includes('/') ? base.slice(0, base.lastIndexOf('/') + 1) : '').concat(href).split('/')
  const out: string[] = []
  for (const p of parts) p === '..' ? out.pop() : p && p !== '.' && out.push(p)
  return out.join('/')
}

export async function parseEpub(buf: ArrayBuffer, fallbackTitle: string): Promise<Book> {
  const files = await unzip(buf)
  const text = (name: string) => new TextDecoder().decode(files.get(name) ?? new Uint8Array())
  const xml = (s: string) => new DOMParser().parseFromString(s, 'application/xml')
  const container = xml(text('META-INF/container.xml'))
  const opfPath = container.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path')
  if (!opfPath || !files.has(opfPath)) throw new Error('This .epub has no table of contents (content.opf).')
  const opf = xml(text(opfPath))
  const meta = (tag: string) => opf.getElementsByTagNameNS('*', tag)[0]?.textContent?.trim() ?? ''
  const items = new Map([...opf.getElementsByTagNameNS('*', 'item')].map((i) => [i.getAttribute('id')!, i]))
  const chapters: Chapter[] = []
  for (const ref of opf.getElementsByTagNameNS('*', 'itemref')) {
    const it = items.get(ref.getAttribute('idref') ?? '')
    if (!it || !/html/.test(it.getAttribute('media-type') ?? '')) continue
    const src = text(resolve(opfPath, it.getAttribute('href')!))
    let doc = new DOMParser().parseFromString(src, 'application/xhtml+xml')
    if (doc.getElementsByTagName('parsererror').length) doc = new DOMParser().parseFromString(src, 'text/html')
    const { title, pars } = htmlParagraphs(doc)
    addChapter(chapters, title || `Part ${chapters.length + 1}`, pars.map(splitSentences))
  }
  if (!chapters.length) throw new Error('No text found in this book. Is it copy protected (DRM)?')
  return { id: '', title: meta('title') || fallbackTitle, author: meta('creator'), chapters }
}

/** Plain text: chapters start at lines like 'Hoofdstuk 3' or 'Chapter 3', else parts of about 300 sentences. */
export function parseTxt(text: string, fallbackTitle: string): Book {
  const chapters: Chapter[] = []
  let title = 'Part 1', pars: string[] = []
  const flush = () => { addChapter(chapters, title, pars.map(splitSentences)); pars = [] }
  for (const block of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const line = block.trim()
    if (/^(hoofdstuk|chapter|deel)\s+\S+/i.test(line) && line.length < 80) { flush(); title = line.split('\n')[0]; continue }
    if (line) pars.push(line)
  }
  flush()
  if (!chapters.length) throw new Error('No text found in this file.')
  return { id: '', title: fallbackTitle, author: '', chapters }
}

export async function readBookFile(file: File): Promise<Book> {
  const name = file.name.replace(/\.[^.]+$/, '')
  const book = /\.epub$/i.test(file.name) ? await parseEpub(await file.arrayBuffer(), name) : parseTxt(await file.text(), name)
  book.id = `b${Date.now().toString(36)}`
  return book
}

/** The book as the app reads it, gzipped: the file kept in the library. */
export async function packBook(b: Book): Promise<Blob> {
  return new Response(new Blob([JSON.stringify(b)]).stream().pipeThrough(new CompressionStream('gzip'))).blob()
}
export async function unpackBook(file: Blob): Promise<Book> {
  const b = JSON.parse(await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text()) as Book
  if (!b?.id || !Array.isArray(b.chapters)) throw new Error('not a book file')
  return b
}

// ---------- storage (IndexedDB) ----------
function openDb(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('dutch-books', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('meta', { keyPath: 'id' }) }
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
async function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  return new Promise((res, rej) => {
    const r = fn(db.transaction(store, mode).objectStore(store))
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
  })
}
export async function saveBook(b: Book): Promise<BookMeta> {
  const m: BookMeta = { id: b.id, title: b.title, author: b.author, chapters: b.chapters.map((c) => c.title), sentences: b.chapters.reduce((n, c) => n + c.s.length, 0), added: Date.now() }
  await run('books', 'readwrite', (s) => s.put(b))
  await run('meta', 'readwrite', (s) => s.put(m))
  return m
}
export const listBooks = () => run<BookMeta[]>('meta', 'readonly', (s) => s.getAll()).then((l) => l.sort((a, b) => b.added - a.added))
export const putBook = (b: Book) => run('books', 'readwrite', (s) => s.put(b))
export const getBook = (id: string) => run<Book | undefined>('books', 'readonly', (s) => s.get(id))
export const getMeta = (id: string) => run<BookMeta | undefined>('meta', 'readonly', (s) => s.get(id))
export const putMeta = (m: BookMeta) => run('meta', 'readwrite', (s) => s.put(m))
export async function deleteBook(id: string): Promise<void> {
  await run('books', 'readwrite', (s) => s.delete(id))
  await run('meta', 'readwrite', (s) => s.delete(id))
}

// ---------- meanings ----------
let dict: { l: [string, string, string][]; f: Record<string, number | string> } | null = null
export async function loadDict(): Promise<void> {
  if (!dict) dict = (await import('./data/dict.json')).default as any
}
export const dictLemma = (i: number) => dict!.l[i]

let phrases: string[][] = []
let packWord = new Map<string, string>()
const phraseId = new Map<string, string>()
const low = (w: string) => w.toLowerCase().replace(/’/g, "'")
export function setPack(entries: Entry[]): void {
  packWord = new Map()
  for (const e of entries) {
    const k = low(e.word).replace(/[^\p{L}' ]/gu, ' ').trim().replace(/\s+/g, ' ')
    if (k.includes(' ')) { phrases.push(k.split(' ')); phraseId.set(k, e.id) }
    else if (!packWord.has(k)) packWord.set(k, e.id)
  }
  phrases = phrases.filter((p) => p.length > 1).sort((a, b) => b.length - a.length)
}

const startsSentence = (nl: string, at: number) => at === 0 || /[.!?:"“”'‘’»«\u2014]\s*$/.test(nl.slice(0, at))
/** Names in the book: words written with a capital in the middle of a sentence, and (almost) never in small
 * letters: "Jan" 288 times and "jan" once is a name, not January. */
export function bookNames(b: Book): Set<string> {
  const lower = new Map<string, number>(), cap = new Map<string, number>()
  const add = (m: Map<string, number>, w: string) => m.set(w, (m.get(w) ?? 0) + 1)
  for (const c of b.chapters) for (const x of c.s) for (const m of x.matchAll(TOKEN)) {
    if (/^\p{Ll}/u.test(m[0])) add(lower, low(m[0]))
    else if (!startsSentence(x, m.index!)) add(cap, low(m[0]))
  }
  return new Set([...cap].filter(([w, n]) => { const l = lower.get(w) ?? 0; return l === 0 || (n >= 20 && n >= 50 * l) }).map(([w]) => w))
}

const TOKEN = /\p{L}+(?:['’]\p{L}+)*/gu
/** Links for one sentence: 'e:<id>' pack word, 'd:<n>' dictionary word, 'n:<word>' no meaning found. */
export function linkSentence(nl: string, names: Set<string>): Link[] {
  const toks = [...nl.matchAll(TOKEN)].map((m) => [m.index!, m.index! + m[0].length, m[0]] as [number, number, string])
  const lw = toks.map((t) => low(t[2]))
  const out: Link[] = []
  for (let i = 0; i < toks.length;) {
    const p = phrases.find((ph) => ph.every((w, j) => lw[i + j] === w))
    if (p) { out.push([toks[i][0], toks[i + p.length - 1][1], `e:${phraseId.get(p.join(' '))}`]); i += p.length; continue }
    const [a, b] = toks[i], l = lw[i]
    i++
    if (names.has(l)) continue // a name: plain text
    const f = dict?.f[l] ?? (packWord.has(l) ? `e:${packWord.get(l)}` : undefined)
    if (typeof f === 'string') out.push([a, b, f])
    else if (typeof f === 'number') out.push([a, b, `d:${f}`])
    else if (l.length > 1 || l === 'u') out.push([a, b, `n:${l}`])
  }
  return out
}
