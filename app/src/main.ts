import './style.css'
import pack from './data/a1.json'
import textsData from './data/texts.json'
import { dayKey, endOfDay, formatInterval, now, setDayStart } from './clock'
import { computeToday, extraOn, extraReviews, forecast, newPool, pickNext, soonCards, todayList, TOPICS, type Mode, type Next, type Today } from './queue'
import { allVoiceUrls, canKeepOffline, downloadVoices, initSpeech, recordedCount, prepare, removeVoices, savedVoiceUrls, setRemoteVoice, speak, stopSpeech, voiceName, voiceUrls } from './speech'
import { type AzureWord, azureOn, canCheck, lcsPairs, micBtn as mic, onCheckResult, openPractice, practiceOpen, scoreWav, setScorer, words as spokenWords } from './pronounce'
import { recordStream } from './wav'
import { lessonOf, SOUND_BY_ID, SOUND_NAME, SOUNDS, soundLevels, soundScoresOf, soundsIn } from './sounds'
import * as cloud from './cloud'
import { mergeProgress } from './merge'
import { type Book, type BookMeta, bookNames, deleteBook, dictLemma, getBook, getMeta, linkSentence, listBooks, loadDict, packBook, putBook, putMeta, readBookFile, saveBook, setPack, unpackBook } from './books'
import { initScheduler, newCard, previewDue, review, State } from './srs'
import { day, defaultSettings, load, migrate, onSave, onSaveFail, reset, restore, save, STEPS_RE } from './store'
import { axisStep, dayRange, hardest, remembered, wordsPerDay } from './stats'
import type { BookState, Entry, Progress, Settings, StoredCard } from './types'

const entries = (pack as Entry[]).slice().sort((a, b) => a.order - b.order)
const byId = new Map(entries.map((e) => [e.id, e]))
let progress: Progress = load()
const app = document.querySelector<HTMLDivElement>('#app')!

// ---------- helpers ----------
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const POS: Record<string, string> = {
  noun: 'noun', verb: 'verb', adj: 'adjective', adv: 'adverb', pron: 'pronoun', prep: 'preposition',
  conj: 'conjunction', num: 'number', art: 'article', phrase: 'phrase', interj: 'interjection', q: 'question word',
}
/** Other words that share an English meaning with e, so an English->Dutch answer can be checked. */
const meanings = (e: Entry) => e.en.split(/[;,](?![^(]*\))/).map((m) => m.trim().toLowerCase()) // ',' same meaning, ';' different ones
function othersHtml(e: Entry): string {
  const lines = meanings(e).map((m) => {
    const ws = entries.filter((o) => o.id !== e.id && meanings(o).includes(m)).map((o) => dutch(o) + (o.cue ? ` (${o.cue})` : ''))
    return ws.length ? `<p class="others">Other words for <i>${esc(m)}</i>: ${esc(ws.join(', '))}</p>` : ''
  })
  return lines.join('')
}

const dutch = (e: Entry) => (e.article ? `${e.article} ${e.word}` : e.word)
const dutchHtml = (e: Entry) =>
  e.article ? `<span class="art art-${e.article}">${e.article}</span> ${esc(e.word)}` : esc(e.word)
const say = (text: string) => speak(text, progress.settings.slowVoice)
const cardMic = (text: string) => (progress.settings.practiceMic ? mic(text) : '')
const micBtn = mic
const SPEAKER = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4zm12.5 3a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>`
const speakBtn = (text: string, label = 'Play') =>
  `<button class="speak" data-say="${esc(text)}" aria-label="${label}">${SPEAKER}</button>`

type Tab = 'home' | 'read' | 'speak' | 'words' | 'settings'
function nav(active: Tab): string {
  const t = (id: Tab, href: string, label: string) => `<a href="${href}" class="${active === id ? 'on' : ''}">${label}</a>`
  return `<nav class="tabs">${t('home', '#/', 'Home')}${t('read', '#/read', 'Read')}${t('speak', '#/speak', 'Speak')}${t('words', '#/words', 'Words')}${t('settings', '#/settings', 'Settings')}</nav>`
}

function toast(msg: string): void {
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = msg
  document.body.append(el)
  setTimeout(() => el.remove(), 3500)
}

/** Settings that change the scheduler or the clock take effect right away. */
async function applySettings(): Promise<void> {
  setDayStart(progress.settings.dayStartHour)
  await initScheduler(progress.settings)
}

// ---------- home ----------
type DayPlan = { date: Date; fwd: number; rev: number; nw: number; nr: number }
/** Today and the next 6 days: reviews already planned (per side), and the new cards your settings will add. */
function weekPlan(today: Today, extra: Today, t: Date): DayPlan[] {
  const st = progress.settings
  const due = (d: Today) => d.reviews.length + d.learningNow.length + soonCards(d, t).length
  const out: DayPlan[] = [{ date: t, fwd: due(today), rev: due(extra), nw: today.newWords.length, nr: extra.reverseNew.length }]
  // English->Dutch cards waiting to start, and words not started yet, after today's new ones
  let pending = Object.values(progress.cards).filter((c) => c.dir === 'en-nl' && c.fsrs.state === State.New && !c.suspended).length - extra.reverseNew.length + today.newWords.length
  let left = newPool(progress, entries).pool.length - today.newWords.length
  for (const f of forecast(progress, t, 6)) {
    const nr = st.reverse ? Math.min(Math.max(0, pending), st.newPerDay) : 0
    const nw = Math.min(Math.max(0, left), st.newPerDay)
    out.push({ date: f.date, fwd: f.fwd, rev: f.rev, nw, nr })
    pending += nw - nr; left -= nw
  }
  return out
}
/** Today's cards by kind, one short row each (kinds with none are left out). */
function splitHtml(f: DayPlan): string {
  const rows: [number, string, string][] = [[f.fwd, 's-fwd', 'NL→EN'], [f.nw, 's-new', f.nw === 1 ? 'new word' : 'new words'], [extraOn(progress, f.date) ? f.rev + f.nr : 0, 's-rev', 'EN→NL']]
  return `<p class="split4" data-test="split">${rows.filter(([n]) => n).map(([n, c, l]) => `<span><i class="${c}"></i>${n} ${l}</span>`).join('')}</p>`
}
function planText(f: DayPlan, i: number): string {
  const name = i === 1 ? 'Tomorrow' : f.date.toLocaleDateString('en-GB', { weekday: 'short' })
  if (i === 0) {
    const d = day(progress, dayKey(now())), ex = extraReviews(progress, now())
    return `<b>Done today ${d.newSeen + d.reverseSeen + d.reviews}</b> · ${Math.max(0, d.reviews - ex)} NL→EN · ${d.newSeen} new · ${d.reverseSeen + ex} EN→NL`
  }
  return `<b>${name} ${f.fwd + f.nw}</b> · <span>${f.fwd} NL→EN</span>${f.nw ? ` · <span>~${f.nw} new</span>` : ''}${f.rev + f.nr ? ` · <span>+${f.rev + f.nr} EN→NL</span>` : ''}`
}
/** The button that adds English to Dutch to today's list, for when there is time. '' when there is none. */
function extraHtml(x: Today): string {
  const n = x.reviews.length + x.learningNow.length + soonCards(x, now()).length + x.reverseNew.length
  if (!n) return ''
  return extraOn(progress, now())
    ? `<button class="btn wide extra" data-act="extra" data-test="extra-on"><span>✓ English → Dutch added</span><span class="n">take out</span></button>`
    : `<button class="btn wide extra" data-act="extra"><span>+ English → Dutch</span><span class="n" data-test="extra">${n} card${n === 1 ? '' : 's'}</span></button>`
}
function renderHome(): void {
  const t = now()
  const today = computeToday(progress, entries, t)
  const extra = computeToday(progress, entries, t, 'extra'), extraBox = extraHtml(extra)
  const dueCount = today.reviews.length + today.learningNow.length
  const plan = weekPlan(today, extra, t)
  const added = extraOn(progress, t) ? plan[0].rev + plan[0].nr : 0 // English to Dutch, when added to today
  const total = plan[0].fwd + plan[0].nw + added
  const later = todayList(progress, entries, t).learningLater
  const max = Math.max(5, total, ...plan.map((f) => f.fwd + f.nw))
  const cards = Object.values(progress.cards).filter((c) => c.fsrs.state !== State.New)
  const stages = { learning: 0, getting: 0, known: 0 }
  for (const c of cards) if (c.dir === 'nl-en' && !c.suspended) stages[stageOf(c)]++
  const tToday = practisedSecs(dayKey(t))
  let tWeek = 0
  for (let i = 0; i < 7; i++) tWeek += practisedSecs(dayKey(new Date(t.getTime() - i * 86400e3)))
  const d = day(progress, dayKey(t))
  const nlDay = t.toLocaleDateString('nl-NL', { weekday: 'long' }), nlDate = t.toLocaleDateString('nl-NL', { day: 'numeric', month: 'long' })
  const enDay = t.toLocaleDateString('en-GB', { weekday: 'long' })
  app.innerHTML = `
  <main class="page">
    <header class="top day-top" data-test="day"><b>${nlDay}</b> ${nlDate} <span class="sub">· ${enDay}</span></header>
    <section class="panel hero">
      <div class="big-count"><span class="num" data-test="total" data-n="${total}">${total || '✓'}</span><span class="lbl">${total ? 'to study' : later.length ? 'Done for now' : 'Done for today'}</span></div>
      ${total ? `${splitHtml(plan[0])}<button class="btn primary" data-act="study">Study</button>` : ''}
      <div class="row">
        ${total ? `<button class="btn" data-act="quick" ${dueCount ? '' : 'disabled'}>Quick ${progress.settings.quickMinutes} min</button>` : ''}
        <button class="btn" data-act="more" data-n="10">+10 new words</button>
      </div>
      ${extraBox}
      <button class="src" data-act="pick">New words: <b data-test="src">${esc(sourceName())}</b> <i>change</i></button>
      ${later.length && !total ? `<p class="hint">${later.length} card(s) come back ${formatWhen(later[0])}.</p>` : ''}
    </section>
    <section class="panel">
      <h2>This week <span class="done-today" data-test="done">Done today: ${d.newSeen + d.reverseSeen + d.reviews}</span></h2>
      <div class="bars">${plan.map((f, i) => {
        const h = (n: number) => `height:${Math.round((n / max) * 100)}%`
        const ex = i ? 0 : added, all = f.fwd + f.nw + ex
        return `<button class="bar ${i === 1 ? 'sel' : ''}" data-act="fc" data-i="${i}"><span class="n">${all || (i ? '' : '✓')}</span>
          <span class="stack"><i class="s-rev" style="${h(ex)}"></i><i class="s-new" style="${h(f.nw)}"></i><i class="s-fwd" style="${h(f.fwd)}"></i></span>
          <span class="d">${i === 0 ? 'Today' : f.date.toLocaleDateString('en-GB', { weekday: 'short' })}</span></button>`
      }).join('')}
      </div>
      <p class="hint" data-fc-detail>${planText(plan[1], 1)}</p>
    </section>
    <section class="panel">
      <div class="stats" data-test="stats">
        <div><b>${stages.learning}</b><span>learning</span></div>
        <div><b>${stages.getting}</b><span>getting there</span></div>
        <div><b>${stages.known}</b><span>known</span></div>
      </div>
      <p class="time-line" data-test="time">Practised today <b>${fmtTime(tToday)}</b> · last 7 days <b>${fmtTime(tWeek)}</b></p>
      <a class="more-link" href="#/progress">See your progress ›</a>
    </section>
    <div data-pick></div>
  </main>${nav('home')}`
}

// ---------- progress ----------
const shortDay = (key: string) => new Date(`${key}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
let wordDays: { day: string; n: number }[] = []
const PL = { w: 310, h: 110, right: 36 } // the chart's drawing size; right: room for the numbers
const plX = (i: number) => 5 + (i * (PL.w - PL.right - 10)) / Math.max(1, wordDays.length - 1)
function wordsChart(): string {
  if (wordDays.length < 2) return ''
  const L = wordDays.length - 1, top = wordDays[L].n, step = axisStep(top)
  const y = (v: number) => PL.h - 4 - (v / Math.max(top, step)) * (PL.h - 14)
  const pts = wordDays.map((d, i) => `${plX(i).toFixed(1)},${y(d.n).toFixed(1)}`).join(' ')
  const lines = Array.from({ length: Math.floor(top / step) + 1 }, (_, i) => i * step)
  return `<svg class="pl" viewBox="0 0 ${PL.w} ${PL.h + 18}" role="img" aria-label="Words started: ${wordDays[0].n} on ${shortDay(wordDays[0].day)}, ${top} today" data-words-chart>
    ${lines.map((v) => `<line x1="0" x2="${PL.w - PL.right}" y1="${y(v)}" y2="${y(v)}"/><text x="${PL.w}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('')}
    <polygon points="${plX(0)},${y(0)} ${pts} ${plX(L)},${y(0)}"/><polyline points="${pts}"/>
    <line class="at" x1="${plX(L)}" x2="${plX(L)}" y1="6" y2="${y(0)}" hidden/><circle cx="${plX(L)}" cy="${y(top)}" r="4.5"/>
    <text x="0" y="${PL.h + 14}">${shortDay(wordDays[0].day)}</text><text x="${PL.w - PL.right}" y="${PL.h + 14}" text-anchor="end">today</text></svg>`
}
const wordsNote = () => { const L = wordDays.length - 1; return `+${wordDays[L].n - (wordDays[L - 7]?.n ?? 0)} in the last 7 days` }
/** Slide a finger or the mouse over the chart: that day's number instead of today's. */
function wordsAt(svg: SVGElement, clientX: number | null): void {
  const L = wordDays.length - 1, r = svg.getBoundingClientRect()
  const x = clientX === null ? Infinity : ((clientX - r.left) / r.width) * PL.w
  const i = Math.max(0, Math.min(L, Math.round(((x - 5) / (PL.w - PL.right - 10)) * L)))
  const [px, py] = svg.querySelector('polyline')!.getAttribute('points')!.split(' ')[i].split(',')
  const dot = svg.querySelector('circle')!, at = svg.querySelector('.at')!
  dot.setAttribute('cx', px); dot.setAttribute('cy', py)
  at.setAttribute('x1', px); at.setAttribute('x2', px); at.toggleAttribute('hidden', clientX === null)
  document.querySelector('[data-test=p-words]')!.innerHTML = `<b>${wordDays[i].n}</b> <span>${clientX === null ? wordsNote() : i === L ? 'today' : `on ${shortDay(wordDays[i].day)}`}</span>`
}
function renderProgress(): void {
  const t = now(), today = dayKey(t), month = t.getTime() - 30 * 86400e3, log = progress.log
  const inPack = (id: string) => byId.has(id)
  wordDays = wordsPerDay(log, inPack, today)
  const weekAgo = new Date(t); weekAgo.setDate(t.getDate() - 6)
  const mins = dayRange(dayKey(weekAgo), today).map((k) => ({ k, m: Math.round(practisedSecs(k) / 60) })), most = Math.max(1, ...mins.map((x) => x.m))
  const all = remembered(log, month), hard = hardest(log, month, inPack)
  const side = (name: string, dir: string) => { const r = remembered(log, month, dir); return r.n ? `<div class="rem"><span>${name}</span><i><u style="width:${r.pct}%"></u></i><b>${r.pct}%</b></div>` : '' }
  app.innerHTML = `
  <main class="page">
    <header class="study-top"><a class="close" href="#/" aria-label="Back">←</a><b>Progress</b><span></span></header>
    ${wordDays.length ? `<section class="panel"><h2>Words started</h2>
      <p class="pbig" data-test="p-words"><b>${wordDays[wordDays.length - 1].n}</b> <span>${wordsNote()}</span></p>${wordsChart()}</section>`
    : '<section class="panel"><p class="hint">Your progress shows here once you have studied some words.</p></section>'}
    ${all.n ? `<section class="panel"><h2>Remembered <small>last 30 days</small></h2>
      <p class="pbig" data-test="p-rem"><b>${all.pct}%</b> <span>of ${all.n} reviews, goal ${Math.round(progress.settings.desiredRetention * 100)}%</span></p>
      ${side('NL→EN', '|nl-en')}${side('EN→NL', '|en-nl')}</section>` : ''}
    <section class="panel"><h2>Minutes a day</h2>
      <div class="pmin" data-test="p-min">${mins.map((x) => `<span><b>${x.m}</b><i style="height:${Math.round((70 * x.m) / most)}px"></i><small>${x.k === today ? 'Today' : new Date(`${x.k}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short' })}</small></span>`).join('')}</div></section>
    ${hard.length ? `<section class="panel"><h2>Hardest words <small>last 30 days</small></h2>
      <div data-test="p-hard">${hard.map(([id, n]) => { const e = byId.get(id)!; return `<div class="phard"><span><b>${dutchHtml(e)}</b> ${esc(e.en)}</span><small>missed ${n}×</small>${speakBtn(dutch(e))}</div>` }).join('')}</div></section>` : ''}
  </main>${nav('home')}`
  const svg = app.querySelector<SVGElement>('[data-words-chart]')
  if (!svg) return
  svg.addEventListener('pointerdown', (e) => wordsAt(svg, e.clientX))
  svg.addEventListener('pointermove', (e) => wordsAt(svg, e.clientX))
  svg.addEventListener('pointerleave', () => wordsAt(svg, null))
}

// ---------- new words from ----------
/** The name of the choice in use; 'Most useful' again once a choice has run out. */
function sourceName(): string {
  const st = progress.settings, id = st.newFrom.slice(2)
  if (!st.newFrom || !newPool(progress, entries).chosen) return 'Most useful'
  return st.newFrom.startsWith('b:') ? st.newBook!.name : TOPICS[id] ?? id
}
const shortTitle = (t: string) => t.split(/ - |: /)[0]
/** How often each pack word is in a book; counted once per book and pack, then kept with the book. */
async function bookCounts(m: BookMeta): Promise<NonNullable<BookMeta['words']>> {
  const v = `${entries.length}`
  if (m.words?.v === v) return m.words
  const [book] = await Promise.all([getBook(m.id), loadDict()])
  const { counts, total } = bookWordList(book ? linkBook(book) : [])
  const words = { v, total, n: counts.filter(([r]) => r.startsWith('e:')).map(([r, k]) => [r.slice(2), k] as [string, number]) }
  const cur = await getMeta(m.id)
  if (cur) await putMeta({ ...cur, words })
  return words
}
/** The words to learn for a book, most common in it first, until you know 90% of its words (then 95%, then all). */
function bookNeed(w: NonNullable<BookMeta['words']>): string[] {
  const isNew = (id: string) => wordStatus(byId.get(id)!).label === 'new'
  const n = w.n.filter(([id]) => byId.has(id))
  const known = n.reduce((a, [id, k]) => a + (isNew(id) ? 0 : k), 0)
  const todo = n.filter(([id]) => isNew(id))
  for (const goal of [0.9, 0.95]) {
    if (known >= goal * w.total) continue
    let have = known, i = 0
    while (i < todo.length && have < goal * w.total) have += todo[i++][1]
    return todo.slice(0, i).map(([id]) => id)
  }
  return todo.map(([id]) => id)
}
const pickOpen = () => !!document.querySelector('.pick')
async function openPicker(): Promise<void> {
  const on = sourceName() === 'Most useful' ? '' : progress.settings.newFrom
  const chip = (id: string, name: string, n: number | string) =>
    `<button class="chip ${on === id ? 'on' : ''}" data-act="pick-set" data-from="${esc(id)}" ${n === 0 ? 'disabled' : ''}><span>${esc(name)}</span>${n === '' ? '' : ` <small>${n}</small>`}</button>`
  const left = (from: string) => newPool({ ...progress, settings: { ...progress.settings, newFrom: from } }, entries).chosen
  const part = (name: string, chips: string) => `<div><h3>${name}</h3><div class="chips">${chips}</div></div>`
  const el = document.querySelector<HTMLElement>('[data-pick]')!
  el.innerHTML = `<div class="dim" data-act="pick-close"></div><div class="sheet"><div class="sheet-in pick">
    <button class="close" data-act="pick-close" aria-label="Close">✕</button>
    <h2>New words from</h2>
    <div class="chips">${chip('', 'Most useful', '')}</div>
    ${part('Topic', Object.entries(TOPICS).map(([id, name]) => chip(`t:${id}`, name, left(`t:${id}`))).join(''))}
    <div data-pick-books></div>
    ${part('Level', LEVELS.filter((l) => /^[ABC]\d$/.test(l)).map((l) => chip(`l:${l}`, l, left(`l:${l}`))).join(''))}
  </div></div>`
  // books: the ones on this device, then the ones only in your library (fetched when chosen)
  const box = el.querySelector<HTMLElement>('[data-pick-books]')!
  const here = await listBooks().catch(() => [] as BookMeta[])
  let away: { id: string; title: string }[] = []
  const show = () => {
    const all = [...here.map((b) => ({ id: b.id, title: b.title, n: b.words?.v === `${entries.length}` ? bookNeed(b.words).length : '' as number | '' })), ...away.map((b) => ({ ...b, n: '' as number | '' }))]
      .sort((a, b) => a.title.localeCompare(b.title, 'nl', { numeric: true }))
    box.innerHTML = all.length ? part('Book', all.map((b) => chip(`b:${b.id}`, shortTitle(b.title), b.n)).join('')) : ''
  }
  show()
  if (cloud.signedIn() && cloud.isApproved() === null) await cloud.checkApproved().catch(() => null)
  if (cloud.libraryOn()) {
    const lib = await cloud.libraryList().catch(() => [] as cloud.LibBook[])
    away = lib.filter((b) => !here.some((h) => h.id === b.id))
    if (box.isConnected) show()
  }
  for (const b of here) { // count the words of new books one by one, the numbers fill in
    if (!box.isConnected) return
    if (b.words?.v === `${entries.length}`) continue
    b.words = await bookCounts(b)
    if (box.isConnected) show()
    await new Promise((r) => setTimeout(r, 30))
  }
}
async function pickSource(from: string, el: HTMLButtonElement): Promise<void> {
  const st = progress.settings
  let book: Settings['newBook']
  if (from.startsWith('b:')) {
    const id = from.slice(2)
    el.disabled = true; el.insertAdjacentHTML('beforeend', ' <small>…</small>')
    try {
      const meta = (await getMeta(id)) ?? await saveBook(await unpackBook(await cloud.libraryGet(id)))
      book = { name: shortTitle(meta.title), ids: bookNeed(await bookCounts(meta)) }
    } catch (e) {
      toast(`Could not get the book: ${(e as Error).message}`)
      if (pickOpen()) void openPicker()
      return
    }
    if (!book.ids.length) { toast('You have started all our words of this book.'); if (pickOpen()) void openPicker(); return }
    if (!el.isConnected && !pickOpen()) return // closed while the book was loading
  }
  st.newFrom = from
  if (book) st.newBook = book; else delete st.newBook
  progress.settingsAt = Date.now(); save(progress)
  renderHome()
}

function formatWhen(c: StoredCard): string {
  return `in ${formatInterval(new Date(c.fsrs.dueAt).getTime() - now().getTime())}`
}

// ---------- study ----------
interface Session {
  mode: Mode
  answered: number
  startedAt: number
  current: Next
  revealed: boolean
  shownAt: number
  undo: (() => void) | null
  undoNext: Next
}
let session: Session | null = null

function startSession(mode: Mode): void {
  session = { mode, answered: 0, startedAt: now().getTime(), current: null, revealed: false, shownAt: 0, undo: null, undoNext: null }
  nextCard()
}

function nextCard(): void {
  const s = session!
  const t = now()
  if (s.mode === 'quick' && t.getTime() - s.startedAt >= progress.settings.quickMinutes * 60e3)
    return renderDone(`Your ${progress.settings.quickMinutes} minutes are done.`)
  s.current = pickNext(progress, todayList(progress, entries, t, s.mode), s.answered, t)
  s.revealed = false
  s.shownAt = t.getTime()
  if (!s.current) return renderDone()
  renderCard()
  const { entry, dir } = currentInfo()
  if (progress.settings.autoplay && dir === 'nl-en') say(dutch(entry))
}

function currentInfo(): { entry: Entry; dir: 'nl-en' | 'en-nl'; card: StoredCard | null } {
  const c = session!.current!
  if (c.kind === 'new') return { entry: c.entry, dir: 'nl-en', card: progress.cards[`${c.entry.id}|nl-en`] ?? null }
  return { entry: byId.get(c.card.entryId)!, dir: c.card.dir, card: c.card }
}

function renderCard(): void {
  const s = session!
  const t = now()
  const today = todayList(progress, entries, t, s.mode)
  const { entry: e, dir, card } = currentInfo()
  const isNew = !card || card.fsrs.state === State.New
  const fsrs = card ? card.fsrs : newCard(t)
  const dues = previewDue(fsrs, t)
  const labels = ['Again', 'Hard', 'Good', 'Easy']
  const noEasy = easyLocked(card)
  const pos = e.pos.split('/').map((x) => POS[x] ?? x).join(' · ')
  const front = dir === 'nl-en'
    ? `<div class="word">${dutchHtml(e)}</div><div class="btns">${speakBtn(dutch(e))}${cardMic(dutch(e))}</div>`
    : `<div class="word en">${esc(e.en)}</div>${e.cue ? `<p class="cue">(${esc(e.cue)})</p>` : ''}<p class="ask">${e.pos === 'noun' ? 'In Dutch, with de or het?' : 'In Dutch?'}</p>`
  const back = `
    <div class="answer">
      ${dir === 'en-nl' ? `<div class="word small">${dutchHtml(e)} ${speakBtn(dutch(e))}${cardMic(dutch(e))}</div>` : `<div class="meaning">${esc(e.en)}</div>`}
      ${e.plural ? `<p class="meta">plural: <b>${esc(e.plural)}</b></p>` : ''}
      ${e.exNl ? `<div class="example"><p class="ex-nl">${esc(e.exNl)} <span class="btns">${speakBtn(e.exNl, 'Play sentence')}${cardMic(e.exNl)}</span></p><p class="ex-en">${esc(e.exEn)}</p></div>` : ''}
      ${e.note ? `<p class="note">${esc(e.note)}</p>` : ''}
      ${dir === 'en-nl' ? othersHtml(e) : ''}
      <button class="report" data-act="flag">${progress.flags?.[e.id] ? '⚑ Reported: ' + esc(progress.flags[e.id]) : '⚑ Report a mistake'}</button>
    </div>`
  app.innerHTML = `
  <main class="page study">
    <header class="study-top">
      <button class="close" data-act="home" aria-label="Stop">✕</button>
      <div class="counts"><span class="c-new" title="new">${today.newWords.length + today.reverseNew.length}</span>
        <span class="c-learn" title="learning">${today.learningNow.length + today.learningLater.length}</span>
        <span class="c-review" title="reviews">${today.reviews.length + (today.extraReviews?.length ?? 0)}</span></div>
      <button class="undo" data-act="undo" ${s.undo ? '' : 'disabled'}>Undo</button>
    </header>
    <section class="flash ${s.revealed ? 'revealed' : ''}" data-act="${s.revealed ? '' : 'reveal'}">
      <div class="tags">${isNew ? '<span class="tag new">new</span>' : ''}${card?.leech ? '<span class="tag leech">leech</span>' : ''}${dir === 'en-nl' ? '<span class="tag">English → Dutch</span>' : ''}<span class="tag">${pos}</span></div>
      <div class="front">${front}</div>
      ${s.revealed ? back : '<p class="tap">Tap to show the answer</p>'}
    </section>
    <footer class="grades">
      ${s.revealed
        ? labels.map((l, i) => `<button class="grade g${i + 1}" data-grade="${i + 1}" ${i === 3 && noEasy ? 'disabled title="Seen today already: Good is enough"' : ''}><b>${l}</b><span>${formatInterval(dues[i] - t.getTime())}</span></button>`).join('')
        : `<button class="btn primary wide" data-act="reveal">Show answer</button>`}
    </footer>
  </main>`
}

function reveal(): void {
  const s = session!
  if (!s.current || s.revealed) return
  s.revealed = true
  renderCard()
  const { entry, dir } = currentInfo()
  if (progress.settings.autoplay && dir === 'en-nl') say(dutch(entry))
}

function answer(grade: number): void {
  const s = session!
  if (!s.current || !s.revealed) return
  const t = now()
  const st = progress.settings
  s.undoNext = s.current
  const { entry, dir } = currentInfo()
  const key = `${entry.id}|${dir}`
  s.undo = undoPoint(entry.id, dayKey(t))
  const card: StoredCard = progress.cards[key] ?? { key, entryId: entry.id, dir, fsrs: newCard(t) }
  const before = card.fsrs.state
  card.fsrs = review(card.fsrs, grade, t)
  progress.cards[key] = card
  const d = day(progress, dayKey(t))
  if (before === State.New) dir === 'nl-en' ? d.newSeen++ : d.reverseSeen++
  else if (before === State.Review) d.reviews++
  // leech: a word you keep forgetting (like Anki: at the threshold, then every half threshold)
  const lapses = Number(card.fsrs.lapses ?? 0)
  const T = st.leechThreshold
  if (before === State.Review && grade === 1 && lapses >= T && (lapses - T) % Math.max(1, Math.ceil(T / 2)) === 0) {
    card.leech = true
    if (st.leechAction === 'suspend') { card.suspended = true; card.pausedAt = Date.now() }
    toast(`"${dutch(entry)}" is a leech: forgotten ${lapses} times.${card.suspended ? ' It is paused; find it under Words.' : ''}`)
  }
  // learned a word (first time it reaches the review stage): its English to Dutch card starts tomorrow
  const revKey = `${entry.id}|en-nl`
  if (dir === 'nl-en' && card.fsrs.state === State.Review && !progress.cards[revKey]) {
    progress.cards[revKey] = { key: revKey, entryId: entry.id, dir: 'en-nl', fsrs: newCard(t), availableFrom: endOfDay(t).getTime() }
  }
  progress.log.push({ t: t.getTime(), key, grade, before, ms: t.getTime() - s.shownAt })
  if (progress.queued?.includes(entry.id)) progress.queued = progress.queued.filter((x) => x !== entry.id)
  save(progress)
  s.answered++
  nextCard()
}

/** What an answer changes (both cards of the word, today's counts, the log, the queue), to put it back. */
function undoPoint(id: string, dk: string): () => void {
  const keys = [`${id}|nl-en`, `${id}|en-nl`]
  const was = JSON.stringify([keys.map((k) => progress.cards[k] ?? null), progress.days[dk] ?? null, progress.queued ?? null])
  const n = progress.log.length
  return () => {
    const [cards, d, queued] = JSON.parse(was)
    keys.forEach((k, i) => { if (cards[i]) progress.cards[k] = cards[i]; else delete progress.cards[k] })
    if (d) progress.days[dk] = d; else delete progress.days[dk]
    if (queued) progress.queued = queued; else delete progress.queued
    progress.log = progress.log.slice(0, n)
  }
}

function undo(): void {
  const s = session
  if (!s?.undo) return
  s.undo()
  save(progress)
  s.current = s.undoNext
  s.undo = null
  s.answered = Math.max(0, s.answered - 1)
  s.revealed = true
  // the card object must come from the restored progress
  if (s.current?.kind === 'card') s.current = { kind: 'card', card: progress.cards[s.current.card.key] }
  renderCard()
}

function renderDone(msg = ''): void {
  const t = now()
  const today = todayList(progress, entries, t)
  const later = today.learningLater[0]
  const left = today.reviews.length + (today.extraReviews?.length ?? 0) + today.newWords.length + today.reverseNew.length + today.learningNow.length
  app.innerHTML = `
  <main class="page">
    <section class="panel hero done">
      <h1>${msg || (left || later ? 'All done for now!' : 'Done for today!')}</h1>
      <p>${session?.answered ?? 0} cards this session.</p>
      ${later ? `<p class="hint">${today.learningLater.length} card(s) come back ${formatWhen(later)}.</p>` : ''}
      ${left ? `<button class="btn primary" data-act="study">Keep going (${left} left)</button>` : ''}
      ${left ? '' : extraHtml(computeToday(progress, entries, t, 'extra')).replace('data-act="extra"', 'data-act="extra-study"')}
      <div class="row">
        <button class="btn" data-act="more-study" data-n="10">+10 new words</button>
        <button class="btn" data-act="home">Home</button>
      </div>
    </section>
  </main>`
  session = null
}

// ---------- words ----------
type WordFilter = 'all' | 'new' | 'learning' | 'getting' | 'known' | 'paused' | 'leech' | 'flagged'
const LABEL: Record<string, string> = { getting: 'getting there' }
const labelOf = (l: string) => LABEL[l] ?? l
let wordFilter: WordFilter = 'all'
let wordSearch = ''
let wordLevel = 'all' // 'all' | 'A1' | 'A2' ...
let wordKind: 'all' | 'word' | 'phrase' = 'all'
const isPhrase = (e: Entry) => e.pos.includes('phrase') || /\s/.test(e.word)
const LEVELS = [...new Set(entries.map((e) => e.level))].sort()

/** How well a started word is remembered, by the wait before its next review (a forgotten word drops back to
 * minutes, so it stays 'learning'): under a week learning, 1 to 3 weeks getting there, 3+ weeks known. */
function stageOf(c: StoredCard): 'learning' | 'getting' | 'known' {
  if (c.fsrs.state !== State.Review || !c.fsrs.lastReviewAt) return 'learning'
  const days = (Date.parse(c.fsrs.dueAt) - Date.parse(c.fsrs.lastReviewAt)) / 86400e3
  return days >= 21 ? 'known' : days >= 7 ? 'getting' : 'learning'
}

// ---------- time practised ----------
// Study: the answer times in the log (each card at most a minute, also for days before this was added).
// Read and Speak: the seconds the app was in use there (a tap, key or scroll in the last minute, or the
// voice or mic running), kept in days[].secs.
let lastActive = Date.now(), activeSecs = 0
for (const ev of ['pointerdown', 'keydown', 'scroll', 'touchstart']) addEventListener(ev, () => { lastActive = Date.now() }, { passive: true, capture: true })
setInterval(() => {
  if (document.hidden || session) return
  if (!/^#\/(read|book|speak)/.test(location.hash)) return
  if (Date.now() - lastActive > 60_000 && !player.on && !ra.on) return
  activeSecs += 15
  if (activeSecs >= 60) keepActive()
}, 15_000)
function keepActive(): void {
  if (!activeSecs) return
  const d = day(progress, dayKey(now()))
  d.secs = (d.secs ?? 0) + activeSecs
  activeSecs = 0
  save(progress, true)
}
document.addEventListener('visibilitychange', () => { if (document.hidden) keepActive() })
let msDays: { log: Progress['log']; n: number; h: number; m: Map<string, number> } | null = null
/** Answer time per study day, added up once (and again when the log or the start of the day changed). */
function studyMs(): Map<string, number> {
  const log = progress.log, h = progress.settings.dayStartHour
  if (!msDays || msDays.log !== log || msDays.n > log.length || msDays.h !== h) msDays = { log, n: 0, h, m: new Map() }
  for (; msDays.n < log.length; msDays.n++) {
    const l = log[msDays.n], k = dayKey(new Date(l.t))
    msDays.m.set(k, (msDays.m.get(k) ?? 0) + Math.min(Math.max(0, l.ms), 60_000))
  }
  return msDays.m
}
function practisedSecs(key: string): number {
  return Math.round((studyMs().get(key) ?? 0) / 1000) + (progress.days[key]?.secs ?? 0) + (key === dayKey(now()) ? activeSecs : 0)
}
const fmtTime = (s: number) => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` }

/** No Easy for a card seen earlier today, or still in its short steps after a miss: knowing it again
 * minutes later is expected, Good is the right answer. */
function easyLocked(card?: StoredCard | null): boolean {
  if (!card) return false
  if (card.fsrs.state === State.Learning || card.fsrs.state === State.Relearning) return true
  const today = dayKey(now())
  for (let i = progress.log.length - 1; i >= 0 && dayKey(new Date(progress.log[i].t)) === today; i--) if (progress.log[i].key === card.key) return true
  return false
}

function wordStatus(e: Entry): { label: WordFilter; card?: StoredCard } {
  const c = progress.cards[`${e.id}|nl-en`]
  if (!c) return { label: 'new' }
  if (c.suspended) return { label: 'paused', card: c }
  if (c.fsrs.state === State.New) return { label: 'new', card: c }
  return { label: stageOf(c), card: c }
}

let wordShown = 100 // rows on screen: all 2,800 at once took seconds on a phone
function wordRows(): string {
  const q = wordSearch.trim().toLowerCase()
  const rows = entries.filter((e) => {
    const s = wordStatus(e)
    if (wordFilter === 'leech') { if (!s.card?.leech) return false }
    else if (wordFilter === 'flagged') { if (!progress.flags?.[e.id]) return false }
    else if (wordFilter !== 'all' && s.label !== wordFilter) return false
    if (wordLevel !== 'all' && e.level !== wordLevel) return false
    if (wordKind !== 'all' && isPhrase(e) !== (wordKind === 'phrase')) return false
    return !q || e.word.toLowerCase().includes(q) || e.en.toLowerCase().includes(q)
  })
  if (!rows.length) return '<p class="hint">No words here.</p>'
  const left = rows.length - wordShown
  return `<p class="hint" data-test="wcount">${rows.length} ${rows.length === 1 ? 'word' : 'words'}</p>` + rows.slice(0, wordShown).map((e) => {
    const s = wordStatus(e)
    const due = s.card && s.card.fsrs.state !== State.New && !s.card.suspended ? ` · next ${formatWhen(s.card)}` : ''
    return `<div class="wrow">
      <div class="wtext"><b>${dutchHtml(e)} <span class="lvl">${esc(e.level)}</span></b><span>${esc(e.en)}</span>${progress.flags?.[e.id] ? `<span class="flagtxt">⚑ ${esc(progress.flags[e.id])} <button class="linkbtn" data-unflag="${e.id}">remove</button></span>` : ''}</div>
      <span class="pill p-${s.label}">${labelOf(s.label)}${s.card?.leech ? ' · leech' : ''}${due}</span>
      <button class="btn small" data-pause="${e.id}">${s.label === 'paused' ? 'Resume' : 'Pause'}</button>
    </div>`
  }).join('') + (left > 0 ? `<button class="btn small" data-act="words-more">Show ${Math.min(200, left)} more (${left} left)</button>` : '')
}

function renderWords(): void {
  const f = (id: WordFilter, label: string) => `<button class="chip ${wordFilter === id ? 'on' : ''}" data-filter="${id}">${label}</button>`
  const n = (pred: (e: Entry) => boolean) => entries.filter(pred).length
  const lv = (id: string, label: string) => `<button class="chip ${wordLevel === id ? 'on' : ''}" data-wlevel="${id}">${label}</button>`
  const kd = (id: typeof wordKind, label: string) => `<button class="chip ${wordKind === id ? 'on' : ''}" data-wkind="${id}">${label}</button>`
  app.innerHTML = `
  <main class="page">
    <header class="top"><h1>Words</h1><p class="sub">Our pack: ${entries.length} words and phrases</p></header>
    <input class="search" type="search" placeholder="Search Dutch or English" value="${esc(wordSearch)}" data-search>
    <div class="chips">${lv('all', 'All levels')}${LEVELS.map((l) => lv(l, `${l} (${n((e) => e.level === l)})`)).join('')}</div>
    <div class="chips">${kd('all', 'Both')}${kd('word', `Words (${n((e) => !isPhrase(e) && (wordLevel === 'all' || e.level === wordLevel))})`)}${kd('phrase', `Phrases (${n((e) => isPhrase(e) && (wordLevel === 'all' || e.level === wordLevel))})`)}</div>
    <div class="chips">${f('all', 'All')}${f('new', 'New')}${f('learning', 'Learning')}${f('getting', 'Getting there')}${f('known', 'Known')}${f('paused', 'Paused')}${f('leech', 'Leeches')}${f('flagged', `Reported (${Object.keys(progress.flags ?? {}).length})`)}</div>
    ${wordFilter === 'flagged' && Object.keys(progress.flags ?? {}).length ? '<button class="btn" data-act="copyflags">Copy the list, to send to Claude</button>' : ''}
    <p class="hint">Pause a word you already know or don't want to study. It stops coming back until you resume it.</p>
    <section class="panel wlist" data-wlist>${wordRows()}</section>
  </main>${nav('words')}`
}

/** Report a word, or clear its report (no message). */
function setFlag(id: string, msg: string): void {
  progress.flags ??= {}
  if (msg) progress.flags[id] = msg; else delete progress.flags[id]
  progress.flagsAt = { ...progress.flagsAt, [id]: Date.now() }
  save(progress)
}

function togglePause(id: string): void {
  const t = now()
  const keys = [`${id}|nl-en`, `${id}|en-nl`]
  const fwd = progress.cards[keys[0]]
  const pause = !fwd?.suspended
  if (!fwd) progress.cards[keys[0]] = { key: keys[0], entryId: id, dir: 'nl-en', fsrs: newCard(t) }
  for (const k of keys) if (progress.cards[k]) { progress.cards[k].suspended = pause; progress.cards[k].pausedAt = Date.now() }
  save(progress)
  document.querySelector('[data-wlist]')!.innerHTML = wordRows()
}

// ---------- reading ----------
interface Gloss { word: string; article: string; en: string; batch: number }
interface Sentence { nl: string; en: string; w: [number, number, string][]; p?: number } // p: starts a paragraph
interface Text { id: string; title: string; en: string; group: string; s: Sentence[] }
const TEXTS = (textsData as unknown as { texts: Text[] }).texts
const GLOSS = (textsData as unknown as { gloss: Record<string, Gloss> }).gloss
let readShowEn = localStorage.getItem('dutch.readEn') === '1' // English under each sentence (remembered)
/** How texts look: 'book' flowing paragraphs (default), 'lines' one sentence a row with its buttons. */
const readLines = () => localStorage.getItem('dutch.readView') === 'lines'
const readOpen = new Set<number>()
let curSents: Sentence[] = [] // the sentences on screen, for the EN button
setPack(entries)

const isStarted = (id: string) => { const c = progress.cards[`${id}|nl-en`]; return !!c && c.fsrs.state !== State.New }
/** A linked word: 'e:<id>' a card in the app pack, 'g:<key>' a meaning from the next batch or the texts,
 * 'd:<n>' the Wiktionary dictionary (books), 'n:<word>' no meaning found. batch: 1 pack, 2 next batch, 0 texts, 3 dictionary, 4 none. */
function wordInfo(ref: string): { word: string; article: string; en: string; entry?: Entry; batch: number } {
  if (ref.startsWith('e:')) { const e = byId.get(ref.slice(2))!; return { word: e.word, article: e.article, en: e.en, entry: e, batch: 1 } }
  if (ref.startsWith('d:')) { const [word, article, en] = dictLemma(Number(ref.slice(2))); return { word, article, en, batch: 3 } }
  if (ref.startsWith('n:')) return { word: ref.slice(2), article: '', en: '', batch: 4 }
  return GLOSS[ref.slice(2)]
}
function coverage(t: { s: Sentence[] }): { known: number; total: number } {
  let known = 0, total = 0
  for (const s of t.s) for (const [, , r] of s.w) { if (r.startsWith('n:')) continue; total++; if (r.startsWith('e:') && isStarted(r.slice(2))) known++ }
  return { known, total }
}
const pct = (c: { known: number; total: number }) => `${Math.round((100 * c.known) / Math.max(1, c.total))}% known`

function renderReadList(): void {
  app.innerHTML = `
  <main class="page">
    <header class="top"><h1>Read</h1><p class="sub">Short texts with the words you learn</p></header>
    <h2 class="group">Your books</h2>
    <section class="panel tlist" data-books><p class="hint">…</p></section>
    <label class="btn file">Import a book (.epub or .txt)<input type="file" accept=".epub,.txt,application/epub+zip,text/plain" data-book-file hidden></label>
    <p class="hint">${cloud.signedIn() ? 'Books you import are also saved to your private library, so your other devices can get them.' : 'Books stay on this device. Sign in (Settings) to keep them in your private library for your other devices.'} Meanings of words outside your pack come from Wiktionary, automatically, so some can be rough. Copy-protected books (DRM) can't be opened.</p>
    <p class="hint">Tap a word for its meaning, EN for the English of a sentence, ${SPEAKER.replace('<svg', '<svg class="inline"')} to hear it, the mic to practise saying it. Underlined words are in your pack but not studied yet.</p>
    ${[...new Set(TEXTS.map((t) => t.group))].map((g) => `<h2 class="group">${esc(g)}</h2>
    <section class="panel tlist">${TEXTS.filter((t) => t.group === g).map((t) => {
      const c = coverage(t)
      return `<a class="trow" href="#/read/${t.id}"><span class="ttext"><b>${esc(t.title)}</b><span>${esc(t.en)} · ${t.s.length} sentences</span></span>
        <span class="pill" data-cov="${t.id}">${Math.round((100 * c.known) / Math.max(1, c.total))}% known</span></a>`
    }).join('')}</section>`).join('')}
  </main>${nav('read')}`
  void showBooks()
}

/** Your books: the ones on this device, then the ones in your library that this device does not have yet. */
let libCache: cloud.LibBook[] | null = null
const BOOK_STATES: [BookState, string][] = [['reading', 'Reading'], ['todo', 'To read'], ['done', 'Finished']]
/** A book is 'to read' until you open a chapter; finished when you say so. */
const bookState = (id: string, last?: number): BookState => progress.books?.[id]?.[0] ?? (last !== undefined ? 'reading' : 'todo')
function setBookState(id: string, s: BookState): void {
  progress.books = { ...progress.books, [id]: [s, Date.now()] }
  save(progress)
}
/** Which groups are open, as left on this device; at first Reading, or To read when you are not reading any. */
const bookFold = (): Partial<Record<BookState, boolean>> => JSON.parse(localStorage.getItem('dutch.bookFold') || '{}')
async function showBooks(): Promise<void> {
  const el = document.querySelector('[data-books]')
  if (!el) return
  const bs = await listBooks().catch(() => [] as BookMeta[])
  let lib: cloud.LibBook[] | null = null
  if (cloud.signedIn() && cloud.isApproved() === null) await cloud.checkApproved().catch(() => null)
  if (cloud.libraryOn()) lib = await cloud.libraryList().catch(() => null)
  libCache = lib
  if (!el.isConnected) return
  const here = new Set(bs.map((b) => b.id)), inLib = new Set((lib ?? []).map((b) => b.id))
  const away = (lib ?? []).filter((b) => !here.has(b.id))
  const notSaved = lib ? bs.filter((b) => !inLib.has(b.id)).length : 0
  const mb = (n: number) => (n < 100_000 ? '0.1' : (n / 1e6).toFixed(1))
  const rows: Record<BookState, string[]> = { reading: [], todo: [], done: [] }
  for (const b of bs) rows[bookState(b.id, b.last)].push(`<a class="trow" href="#/book/${b.id}"><span class="ttext"><b>${esc(b.title)}</b><span>${esc(b.author ? b.author + ' · ' : '')}${b.chapters.length} chapters · ${b.sentences} sentences</span></span></a>`)
  for (const b of away) rows[bookState(b.id)].push(`<div class="trow" data-lib="${esc(b.id)}"><span class="ttext"><b>${esc(b.title)}</b><span>${esc(b.author ? b.author + ' · ' : '')}${mb(b.size)} MB</span></span><button class="btn small" data-act="lib-get" data-id="${esc(b.id)}">Get</button></div>`)
  const fold = bookFold()
  el.innerHTML = BOOK_STATES.filter(([s]) => rows[s].length).map(([s, name]) => {
    const open = fold[s] ?? (s === 'reading' || (s === 'todo' && !rows.reading.length))
    return `<details class="bgroup" data-bgroup="${s}" ${open ? 'open' : ''}><summary data-act="book-fold" data-s="${s}"><b>${name}</b> <span>${rows[s].length}</span></summary>${rows[s].join('')}</details>`
  }).join('')
    + (notSaved ? `<p class="hint" data-test="lib-unsaved">${notSaved === 1 ? '1 book on this device is' : `${notSaved} books on this device are`} not in your library yet. <button class="linkbtn" data-act="lib-save">Save to library</button></p>` : '')
    || '<p class="hint">No books yet.</p>'
}

// ---------- books ----------
let bookCache: { book: Book; sents: Sentence[][] } | null = null
async function openBook(id: string): Promise<typeof bookCache> {
  if (bookCache?.book.id === id) return bookCache
  const [book] = await Promise.all([getBook(id), loadDict()])
  if (!book) return null
  bookCache = { book, sents: linkBook(book) }
  return bookCache
}
/** Every sentence of a book with its words linked to their meanings (loadDict first). */
function linkBook(book: Book): Sentence[][] {
  const names = bookNames(book)
  return book.chapters.map((c) => { const ps = new Set(c.p ?? []); return c.s.map((nl, i) => ({ nl, en: c.en?.[i] ?? '', w: linkSentence(nl, names), ...(ps.has(i) ? { p: 1 } : {}) })) })
}

async function renderBook(id: string): Promise<void> {
  app.innerHTML = `<main class="page"><p class="hint">Opening the book…</p></main>${nav('read')}`
  const h = location.hash
  const [bc, meta] = await Promise.all([openBook(id), getMeta(id)])
  if (location.hash !== h) return // left while it was opening
  if (!bc || !meta) { location.hash = '#/read'; return }
  const { book, sents } = bc
  const all = coverage({ s: sents.flat() })
  app.innerHTML = `
  <main class="page">
    <header class="study-top"><a class="close" href="#/read" aria-label="Back">←</a><b>${esc(book.title)}</b><span></span></header>
    <p class="sub">${esc(book.author)}${book.author ? ' · ' : ''}${pct(all)} of the words</p>
    ${meta.last !== undefined ? `<a class="btn primary" href="#/book/${id}/${meta.last}">Continue: ${esc(book.chapters[meta.last].title)}</a>` : ''}
    <div class="chips" data-test="book-state">${BOOK_STATES.map(([s, name]) => `<button class="chip ${bookState(id, meta.last) === s ? 'on' : ''}" data-act="book-state" data-id="${id}" data-s="${s}">${name}</button>`).join('')}</div>
    <a class="btn" href="#/book/${id}/words" data-test="book-words">Words in this book</a>
    <section class="panel tlist">${book.chapters.map((c, i) => `<a class="trow" href="#/book/${id}/${i}"><span class="ttext"><b>${esc(c.title)}</b><span>${c.s.length} sentences</span></span>
      <span class="pill">${pct(coverage({ s: sents[i] }))}</span></a>`).join('')}</section>
    <button class="btn danger" data-act="book-del" data-id="${id}">Delete this book</button>
  </main>${nav('read')}`
}

/** Words in a book, most common first: the pack words you have not studied yet, and the words not in the pack. */
const bwShow = { pack: 30, dict: 30 }
let bwBook = ''
function bookWordList(sents: Sentence[][]): { counts: [string, number][]; total: number } {
  const n = new Map<string, number>()
  let total = 0
  for (const ch of sents) for (const x of ch) for (const [, , r] of x.w) {
    if (r.startsWith('n:')) continue
    total++
    n.set(r, (n.get(r) ?? 0) + 1)
  }
  return { counts: [...n].sort((a, b) => b[1] - a[1]), total }
}
/** Pack words of the book to study next, most common first (not started, not paused). */
const bookTodo = (counts: [string, number][]) => counts.filter(([r]) => r.startsWith('e:') && wordStatus(byId.get(r.slice(2))!).label === 'new')
async function renderBookWords(id: string): Promise<void> {
  const h = location.hash
  const bc = await openBook(id)
  if (location.hash !== h) return
  if (!bc) { location.hash = '#/read'; return }
  if (bwBook !== id) { bwBook = id; bwShow.pack = 30; bwShow.dict = 30 }
  const { counts, total } = bookWordList(bc.sents)
  const share = (k: number) => Math.round((100 * k) / Math.max(1, total))
  let known = 0, inPack = 0
  for (const [r, k] of counts) if (r.startsWith('e:')) { inPack += k; if (isStarted(r.slice(2))) known += k }
  const todo = bookTodo(counts), dictW = counts.filter(([r]) => { if (!r.startsWith('d:')) return false; const [w, , en] = dictLemma(Number(r.slice(2))); return w.length > 1 && !/^(abbreviation|initialism|symbol)/i.test(en) })
  const top = todo.slice(0, 20), topGain = top.reduce((a, [, k]) => a + k, 0)
  const queued = new Set(progress.queued ?? [])
  const packRow = ([r, k]: [string, number]) => {
    const e = byId.get(r.slice(2))!
    return `<div class="wrow" data-bw="${e.id}">
      <div class="wtext"><b>${dutchHtml(e)} <span class="lvl">${esc(e.level)}</span></b><span>${esc(e.en)}</span></div>
      <span class="pill">${k}× in the book</span>
      ${queued.has(e.id) ? '<span class="pill p-learning">next ✓</span>' : `<button class="btn small" data-act="bw-q" data-id="${e.id}">Study next</button>`}
    </div>`
  }
  const dictRow = ([r, k]: [string, number]) => {
    const w = wordInfo(r), full = w.article ? `${w.article} ${w.word}` : w.word
    return `<div class="wrow">
      <div class="wtext"><b>${w.article ? `<span class="art art-${w.article}">${w.article}</span> ` : ''}${esc(w.word)}</b><span>${esc(w.en)}</span></div>
      <span class="pill">${k}× in the book</span>
      ${speakBtn(full)}
    </div>`
  }
  const more = (k: 'pack' | 'dict', n: number) => (n > bwShow[k] ? `<button class="btn small" data-act="bw-more" data-k="${k}">Show ${Math.min(50, n - bwShow[k])} more (${n - bwShow[k]} left)</button>` : '')
  app.innerHTML = `
  <main class="page">
    <header class="study-top"><a class="close" href="#/book/${id}" aria-label="Back">←</a><b>Words in this book</b><span></span></header>
    <p class="sub" data-test="bw-sum">${esc(bc.book.title)}: you know <b>${share(known)}%</b> of the words. All the words of your pack make <b>${share(inPack)}%</b>.</p>
    <h2 class="group">In your pack, not studied yet: ${todo.length}</h2>
    ${todo.length ? `<p class="hint">Most common in the book first. The top ${top.length} take you from ${share(known)}% to ${share(known + topGain)}%.</p>
    <button class="btn primary" data-act="bw-top" data-test="bw-top">Study the top ${top.length} first</button>
    <section class="panel wlist" data-test="bw-pack">${todo.slice(0, bwShow.pack).map(packRow).join('')}</section>${more('pack', todo.length)}`
    : '<p class="hint">You have started every pack word in this book.</p>'}
    <h2 class="group">Not in your pack yet: ${dictW.length}</h2>
    <p class="hint">Meanings from Wiktionary, automatic, so some are rough. Our next word batches add the most common of these.</p>
    <section class="panel wlist" data-test="bw-dict">${dictW.slice(0, bwShow.dict).map(dictRow).join('')}</section>${more('dict', dictW.length)}
  </main>${nav('read')}`
}

/** English for a book chapter, once: kept with the book on this device (and in the library, if signed in). */
const translating = new Set<string>()
async function translateChapter(bc: NonNullable<typeof bookCache>, n: number): Promise<void> {
  const key = `${bc.book.id}:${n}`
  if (translating.has(key)) return
  translating.add(key)
  const ch = bc.book.chapters[n], sents = bc.sents[n]
  const status = (t: string) => { const el = document.querySelector('[data-en-status]'); if (el) el.textContent = t }
  try {
    if (!cloud.signedIn()) throw new Error('Sign in (Settings > Account and sync) to get English for books.')
    const en = ch.en ?? new Array(ch.s.length).fill('')
    const todo = ch.s.map((_, i) => i).filter((i) => !en[i])
    for (let k = 0; k < todo.length;) { // batches of up to 100 sentences and about 9,000 characters
      const batch: number[] = []
      let chars = 0
      while (k < todo.length && batch.length < 100 && chars + ch.s[todo[k]].length < 9000) { chars += ch.s[todo[k]].length; batch.push(todo[k++]) }
      if (!batch.length) batch.push(todo[k++])
      const out = await cloud.translate(batch.map((i) => ch.s[i]))
      batch.forEach((i, j) => { en[i] = out[j] ?? ''; sents[i].en = en[i] })
      status(`Getting the English… ${Math.round((100 * k) / todo.length)}%`)
    }
    ch.en = en
    await putBook(bc.book)
    if (cloud.libraryOn()) void packBook(bc.book).then((f) => cloud.libraryPut(bc.book, f)).catch(() => {})
    if (location.hash === `#/book/${bc.book.id}/${n}` && readShowEn) await rerenderReader()
  } catch (e) {
    status(`No English yet: ${(e as Error).message}`)
  } finally {
    translating.delete(key)
  }
}

async function renderChapter(id: string, n: number): Promise<void> {
  const h = location.hash
  const [bc, meta] = await Promise.all([openBook(id), getMeta(id)])
  if (location.hash !== h) return // left while it was opening
  if (!bc || !meta || !bc.book.chapters[n]) { location.hash = `#/book/${id}`; return }
  curSents = bc.sents[n]
  if (bookState(id) === 'todo') setBookState(id, 'reading')
  meta.last = n
  putMeta(meta).catch(() => {})
  const last = bc.book.chapters.length - 1
  app.innerHTML = `
  <main class="page reader">
    <header class="study-top"><a class="close" href="#/book/${id}" aria-label="Back">←</a><b>${esc(bc.book.chapters[n].title)}</b>${viewBtns()}</header>
    <p class="hint">Chapter ${n + 1} of ${last + 1}</p>
    ${readShowEn && curSents.some((x) => !x.en) ? `<p class="hint" data-en-status>Getting the English…</p>` : ''}
    <section class="panel text" data-text="book">${textHtml(curSents)}</section>
    <div class="row">${n > 0 ? `<a class="btn" href="#/book/${id}/${n - 1}">← Previous</a>` : ''}${n < last ? `<a class="btn primary" href="#/book/${id}/${n + 1}">Next chapter →</a>` : bookState(id) === 'done' ? '' : `<button class="btn primary" data-act="book-done" data-id="${id}">Finished the book ✓</button>`}</div>
    ${playerBar()}
    <div class="sheet" data-sheet hidden></div>
  </main>${nav('read')}`
  readerShown(`b:${id}:${n}`)
  scrollTo(0, 0)
  if (readShowEn && curSents.some((x) => !x.en)) void translateChapter(bc, n)
}

function wordsHtml(s: Sentence): string {
  let html = '', pos = 0
  for (const [a, b, r] of s.w) {
    const cls = !r.startsWith('e:') ? 'x' : isStarted(r.slice(2)) ? 'k' : 'u'
    html += esc(s.nl.slice(pos, a)) + `<span class="w ${cls}" data-w="${esc(r)}" data-form="${esc(s.nl.slice(a, b))}">${esc(s.nl.slice(a, b))}</span>`
    pos = b
  }
  return html + esc(s.nl.slice(pos))
}

const isQuote = (t: string) => /^["'“‘„«]/.test(t)
/** Where paragraphs start. Books imported before paragraphs were kept: at spoken lines, else every 5 sentences. */
function paraStarts(ss: Sentence[]): boolean[] {
  if (ss.some((x, i) => i > 0 && x.p)) return ss.map((x, i) => i === 0 || !!x.p)
  let run = 0
  return ss.map((x, i) => {
    const st = i === 0 || isQuote(x.nl) || isQuote(ss[i - 1].nl) || run >= 5
    run = st ? 1 : run + 1
    return st
  })
}

/** Book view: the text as paragraphs. Tap a word for its meaning, between words for the sentence. */
function proseHtml(ss: Sentence[]): string {
  const st = paraStarts(ss)
  let html = ''
  ss.forEach((x, i) => {
    if (st[i]) html += `${i ? '</p>' : ''}<p class="para">`
    html += `<span class="ps${ra.open && i === ra.pos ? ' here' : ''}" data-ps="${i}">${psInner(x, i)}</span>${readShowEn ? `<span class="ps-en">${esc(x.en)}</span>` : ' '}`
  })
  return `<div class="prose${readShowEn ? ' with-en' : ''}">${html}</p></div>`
}
/** A sentence in the book view: tappable words, or while reading aloud, coloured by how it was said. */
function psInner(x: Sentence, i: number): string {
  if (!ra.open) return wordsHtml(x)
  const part = ra.partial.get(i)
  if (part) return saidHtml(x.nl, part.map((a) => (a === null ? '-' : a < 60 ? 'r' : a < 80 ? 'o' : 'g')).join(''))
  return progress.spokenMarks?.[x.nl] ? saidHtml(x.nl) : wordsHtml(x)
}
const textHtml = (ss: Sentence[]) => (readLines() ? ss.map(sentenceHtml).join('') : proseHtml(ss))
const viewBtns = () => `<span class="btns"><button class="undo ${readShowEn ? 'on' : ''}" data-act="read-en" aria-label="Show or hide the English">English</button><button class="undo ${readLines() ? 'on' : ''}" data-act="read-view" aria-label="One sentence a row">Lines</button></span>`

// ---------- play the text: play, pause, continue, previous/next sentence, play from a sentence ----------
const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6h2v12H6zm3.5 6L18 18V6z"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/></svg>',
  mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-3.08A7 7 0 0 0 19 11h-2z"/></svg>',
}
const player = { i: 0, on: false, gen: 0, page: '' }
const playerBar = () => `<div class="player" data-player>
  <button data-act="pl-prev" aria-label="Previous sentence">${ICON.prev}</button>
  <button class="pl-main" data-act="pl-play" aria-label="Play">${ICON.play}</button>
  <button data-act="pl-next" aria-label="Next sentence">${ICON.next}</button>
  <span class="pl-pos" data-pl-pos></span>
  ${canCheck() ? `<button data-act="ra-open" aria-label="Read aloud yourself">${ICON.mic}</button>` : ''}
  <button class="pl-slow ${progress.settings.slowVoice ? 'on' : ''}" data-act="pl-slow">Slow</button></div>`
/** A reader page was drawn: a new page starts at its first sentence; the same page keeps its place. */
function readerShown(page: string): void {
  if (player.page !== page) { plStop(); raEnd(); player.i = 0; player.page = page }
  plMark()
  raBar()
}

// ---------- read aloud in the reader: read on at your pace, the app follows and scores; a marker keeps your place ----------
const aloudAt: Record<string, number> = JSON.parse(localStorage.getItem('dutch.aloudAt') ?? '{}')
const ra = { open: false, on: false, pos: 0, gen: 0, busy: 0, talking: false, partial: new Map<number, (number | null)[]>(), partialAz: new Map<number, (AzureWord | null)[]>() }
function raEnd(): void { ra.on = false; ra.open = false; ra.gen++; ra.partial.clear(); ra.partialAz.clear() }
function raMarker(): void {
  aloudAt[player.page] = ra.pos
  localStorage.setItem('dutch.aloudAt', JSON.stringify(aloudAt))
}
/** The bottom bar while reading aloud (the player otherwise). */
function raBar(): void {
  const bar = document.querySelector<HTMLElement>('[data-player]')
  if (!bar) return
  if (!ra.open) { if (bar.dataset.mode === 'ra') { bar.outerHTML = playerBar(); plMark() } return }
  bar.dataset.mode = 'ra'
  const done = ra.pos >= curSents.length
  const pos = `<span class="pl-pos">${done ? 'Done' : `${ra.pos + 1} / ${curSents.length}`}</span>`
  bar.innerHTML = ra.on
    ? `<span class="ra-dot ${ra.talking ? 'on' : ''}"></span><span class="ra-what">${ra.busy ? 'Scoring…' : 'Listening…'}</span>${pos}<button class="pl-slow on" data-act="ra-stop">Stop</button>`
    : `<button class="pl-main" data-act="ra-go" aria-label="${done ? 'Read again from the start' : 'Go on reading aloud'}">${ICON.mic}</button><span class="ra-what">${done ? 'From the start' : ra.pos ? `Go on from ${ra.pos + 1}` : 'Read aloud'}</span>${pos}<button data-act="ra-close" aria-label="Close read aloud">✕</button>`
}
function raRefresh(ids: Iterable<number>): void {
  for (const i of ids) {
    const x = curSents[i]
    if (!x) continue
    const lines = document.querySelector<HTMLElement>(`.text [data-sent="${i}"]`)
    if (lines) { lines.outerHTML = sentenceHtml(x, i); continue }
    const el = document.querySelector<HTMLElement>(`[data-ps="${i}"]`)
    if (el) el.innerHTML = psInner(x, i)
  }
  document.querySelectorAll('.ps.here').forEach((e) => e.classList.remove('here'))
  const here = document.querySelector<HTMLElement>(`[data-ps="${ra.pos}"]`) ?? document.querySelector<HTMLElement>(`.text [data-sent="${ra.pos}"]`)
  if (here && ra.open) {
    here.classList.add('here')
    const r = here.getBoundingClientRect()
    if (r.top < 70 || r.bottom > innerHeight - 170) here.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
}
async function raOpen(from: number): Promise<void> {
  if (!azureOn()) return aloudList(curSents.map((x) => x.nl), from) // no Azure: one sentence at a time in the practice sheet
  plStop()
  ra.open = true
  ra.pos = Math.max(0, Math.min(from, curSents.length - 1))
  ra.partial.clear(); ra.partialAz.clear()
  raRefresh(curSents.map((_, i) => i))
  await raRun()
}
async function raRun(): Promise<void> {
  if (ra.pos >= curSents.length) ra.pos = 0
  const g = ++ra.gen
  ra.on = true
  raBar(); raRefresh([])
  let queue = Promise.resolve()
  const why = await recordStream({
    quietMs: 900, idleMs: 12000, softMs: 14000, hardMs: 24000,
    stopped: () => !ra.on || g !== ra.gen,
    onChunk: (wav) => { ra.busy++; raBar(); queue = queue.then(() => raScore(wav, g)).finally(() => { ra.busy--; if (g === ra.gen) raBar() }) },
    onLevel: (t) => { ra.talking = t; if (g === ra.gen) document.querySelector('.ra-dot')?.classList.toggle('on', t) },
  }).catch(() => { toast('Microphone not allowed. Allow it in the browser settings.'); return 'stopped' as const })
  await queue
  if (g !== ra.gen) return
  ra.on = false
  raMarker(); raBar()
  if (why === 'idle') toast('Paused: heard nothing for a while. Tap the mic to go on.')
}
/** Score one stretch against the next sentences, colour what was read, and move the marker to where you are. */
async function raScore(wav: Blob, g: number): Promise<void> {
  if (g !== ra.gen || ra.pos >= curSents.length) return
  const idx: number[] = []
  let chars = 0
  for (let i = ra.pos; i < curSents.length && idx.length < 4; i++) {
    if (idx.length && chars + curSents[i].nl.length > 450) break
    idx.push(i); chars += curSents[i].nl.length
  }
  let r
  try { r = await scoreWav(idx.map((i) => curSents[i].nl).join(' '), wav) } catch (e) { toast((e as Error).message || 'Scoring failed.'); return }
  if (g !== ra.gen || r.status !== 'Success' || !r.words.length) return
  const sw = idx.map((i) => spokenWords(curSents[i].nl)), flat = sw.flat()
  const az = r.words.filter((w) => w.error !== 'Insertion')
  const acc: (number | null)[] = new Array(flat.length).fill(null), azAt: (AzureWord | null)[] = new Array(flat.length).fill(null)
  let last = -1
  for (const [i, j] of lcsPairs(flat, az.map((w) => spokenWords(w.word).join('')))) {
    if (az[j].error === 'Omission') continue
    acc[i] = Math.round(az[j].accuracy); azAt[i] = az[j]; last = Math.max(last, i)
  }
  if (last < 0) return
  const touched: number[] = []
  let off = 0
  for (let k = 0; k < idx.length; k++) {
    const si = idx[k], n = sw[k].length
    if (off > last) break
    const mine = ra.partial.get(si) ?? new Array(n).fill(null)
    const mineAz = ra.partialAz.get(si) ?? new Array(n).fill(null)
    for (let x = 0; x < n; x++) if (acc[off + x] !== null) { mine[x] = acc[off + x]; mineAz[x] = azAt[off + x] }
    touched.push(si)
    if (last >= off + n - (n > 2 ? 2 : 1)) { // read to the end (the last word may be swallowed)
      const ws = spokenWords(curSents[si].nl), a = mine.map((v) => v ?? 0)
      storeCheck(curSents[si].nl, ws, a.map((v) => v >= 60), Math.round(a.reduce((t, v) => t + v, 0) / Math.max(1, n)),
        { acc: a, words: mineAz.filter((w): w is AzureWord => !!w) })
      ra.partial.delete(si); ra.partialAz.delete(si)
      ra.pos = si + 1
    } else {
      ra.partial.set(si, mine); ra.partialAz.set(si, mineAz)
      ra.pos = si
      break
    }
    off += n
  }
  raMarker()
  raRefresh(touched)
  raBar()
}
/** Without Azure scoring: the practice sheet, one sentence at a time, going on by itself. */
function aloudList(list: string[], i: number): void {
  if (i >= list.length) { toast('Done! Each sentence keeps its score.'); return }
  aloudAt[player.page] = i
  localStorage.setItem('dutch.aloudAt', JSON.stringify(aloudAt))
  openPractice(list[i], say, { label: i + 1 < list.length ? `Next sentence (${i + 2}/${list.length}) →` : 'Done', go: () => aloudList(list, i + 1) }, true,
    { prev: i > 0 ? () => aloudList(list, i - 1) : undefined, next: i + 1 < list.length ? () => aloudList(list, i + 1) : undefined, pos: `${i + 1} / ${list.length}` })
}
function plMark(scroll = false): void {
  document.querySelectorAll('.ps.cur,.sent.cur').forEach((e) => e.classList.remove('cur'))
  const el = document.querySelector<HTMLElement>(`[data-ps="${player.i}"]`) ?? document.querySelector<HTMLElement>(`.text [data-sent="${player.i}"]`)
  if (el && (player.on || player.i > 0)) el.classList.add('cur')
  if (el && scroll) { const r = el.getBoundingClientRect(); if (r.top < 70 || r.bottom > innerHeight - 170) el.scrollIntoView({ block: 'center', behavior: 'smooth' }) }
  const btn = document.querySelector<HTMLElement>('.pl-main')
  if (btn) { btn.innerHTML = player.on ? ICON.pause : ICON.play; btn.setAttribute('aria-label', player.on ? 'Pause' : 'Play') }
  const pos = document.querySelector('[data-pl-pos]')
  if (pos) pos.textContent = curSents.length ? `${player.i + 1} / ${curSents.length}` : ''
}
async function plRun(): Promise<void> {
  const g = ++player.gen
  player.on = true
  while (player.on && g === player.gen && player.i < curSents.length) {
    plMark(true)
    if (curSents[player.i + 1]) prepare(curSents[player.i + 1].nl) // the next sentence's voice, ready in time
    await say(curSents[player.i].nl)
    if (g !== player.gen) return
    await new Promise((r) => setTimeout(r, 300))
    if (g !== player.gen) return
    if (player.i + 1 >= curSents.length) break
    player.i++
  }
  if (g === player.gen) { player.on = false; plMark() }
}
function plStop(): void {
  if (player.on) stopSpeech()
  player.on = false
  player.gen++
  plMark()
}
function plGo(i: number): void {
  player.i = Math.max(0, Math.min(curSents.length - 1, i))
  if (player.on) void plRun()
  else plMark(true)
}
/** Draw the reader page again (English or Lines switched), keeping the place on the page and in the player. */
async function rerenderReader(): Promise<void> {
  const y = scrollY, ch = location.hash.match(/^#\/book\/([^/]+)\/(\d+)/), tx = location.hash.match(/^#\/read\/(.+)/)
  if (ch) await renderChapter(ch[1], Number(ch[2]))
  else if (tx) renderText(decodeURIComponent(tx[1]))
  scrollTo(0, y)
}

function sentenceHtml(s: Sentence, i: number): string {
  const html = wordsHtml(s)
  const showEn = readShowEn || readOpen.has(i)
  return `<div class="sent" data-sent="${i}"><p class="nl">${html}</p>
    <span class="sbtns">${badge(s.nl)}${s.en ? `<button class="entoggle ${showEn ? 'on' : ''}" aria-label="English">EN</button>` : ''}${speakBtn(s.nl, 'Play sentence')}${micBtn(s.nl)}</span>
    ${showEn && s.en ? `<p class="en">${esc(s.en)}</p>` : ''}</div>`
}

function renderText(id: string): void {
  const t = TEXTS.find((x) => x.id === id)
  if (!t) { location.hash = '#/read'; return }
  curSents = t.s
  app.innerHTML = `
  <main class="page reader">
    <header class="study-top"><a class="close" href="#/read" aria-label="Back">←</a><b>${esc(t.title)}</b>${viewBtns()}</header>
    <section class="panel text" data-text="${t.id}">${textHtml(t.s)}</section>
    <p class="hint">${esc(t.en)}. Tap a word for its meaning${readLines() ? '' : ', or the space between words for the whole sentence (and to play from there)'}. Lines: one sentence a row, to practise.</p>
    ${playerBar()}
    <div class="sheet" data-sheet hidden></div>
  </main>${nav('read')}`
  readerShown(`t:${id}`)
}

function showWord(ref: string, form: string, si?: number): void {
  const w = wordInfo(ref)
  const sheet = document.querySelector<HTMLElement>('[data-sheet]')!
  const full = w.article ? `${w.article} ${w.word}` : w.word
  const head = w.article ? `<span class="art art-${w.article}">${w.article}</span> ${esc(w.word)}` : esc(w.word)
  let status = ''
  if (w.entry) {
    const st = wordStatus(w.entry)
    if (st.label !== 'new') status = `<p class="hint">In your pack: <span class="p-${st.label}">${labelOf(st.label)}</span></p>`
    else if (progress.queued?.includes(w.entry.id)) status = '<p class="hint">Comes next when you study.</p>'
    else status = `<button class="btn primary" data-act="queue" data-id="${w.entry.id}">Study this word next</button>`
  } else if (w.batch === 2) status = '<p class="hint">Coming in the next word batch.</p>'
  else if (w.batch >= 3) status = `<p class="hint">${w.batch === 3 ? 'Automatic meaning from Wiktionary. ' : ''}<a href="https://en.wiktionary.org/wiki/${encodeURIComponent(w.word)}#Dutch" target="_blank" rel="noopener">Look it up on Wiktionary</a></p>`
  const isForm = form.toLowerCase() !== w.word.toLowerCase() && !w.word.includes(' ')
  sheet.innerHTML = `<div class="sheet-in">
    <button class="close" data-act="sheet-close" aria-label="Close">✕</button>
    <div class="word small">${head} ${speakBtn(full)}${micBtn(full)}</div>
    ${isForm ? `<p class="hint"><i>${esc(form)}</i> is a form of <b>${esc(w.word)}</b></p>` : ''}
    <p class="meaning">${w.en ? esc(w.en) : '<span class="hint">No meaning found</span>'}</p>
    ${w.entry?.plural ? `<p class="meta">plural: <b>${esc(w.entry.plural)}</b></p>` : ''}
    ${status}
    ${si !== undefined && curSents[si] ? sentenceBox(curSents[si], false) : ''}
  </div>`
  sheet.hidden = false
  if (progress.settings.autoplay) say(full)
}

/** The sentence in the sheet: hear it, practise it, its English (hidden until asked). */
function sentenceBox(x: Sentence, whole: boolean, si?: number): string {
  return `<div class="sheet-sent">${whole ? `<p class="nl">${wordsHtml(x)}</p>` : `<p class="hint">In the sentence: <i>${esc(x.nl.length > 90 ? x.nl.slice(0, 88) + '…' : x.nl)}</i></p>`}
    <span class="sbtns">${badge(x.nl)}${x.en ? `<button class="entoggle" data-act="sheet-en" aria-label="English">EN</button>` : ''}${speakBtn(x.nl, 'Play sentence')}${micBtn(x.nl)}</span>
    ${x.en ? `<p class="en" hidden>${esc(x.en)}</p>` : ''}
    ${si !== undefined ? `<span class="row"><button class="btn small" data-act="play-from" data-si="${si}">${ICON.play.replace('<svg', '<svg class="inline"')} Play from here</button>${canCheck() ? `<button class="btn small" data-act="ra-from" data-si="${si}">${ICON.mic.replace('<svg', '<svg class="inline"')} Read aloud from here</button>` : ''}</span>` : ''}</div>`
}

function showSentence(si: number): void {
  const x = curSents[si]
  if (!x) return
  const sheet = document.querySelector<HTMLElement>('[data-sheet]')!
  sheet.innerHTML = `<div class="sheet-in" data-sheet-si="${si}"><button class="close" data-act="sheet-close" aria-label="Close">✕</button>${sentenceBox(x, true, si)}</div>`
  sheet.hidden = false
}

function queueWord(id: string): void {
  progress.queued = [...(progress.queued ?? []).filter((x) => x !== id), id]
  day(progress, dayKey(now())).extraNew += 1 // an extra word, not one of today's planned ones
  save(progress)
  toast(`"${dutch(byId.get(id)!)}" comes next when you study.`)
}

// ---------- speak ----------
const scoreCls = (n: number) => (n >= 80 ? 'good' : n >= 50 ? 'mid' : 'low')
const badge = (text: string) => { const n = progress.spoken?.[text]; return n === undefined ? '' : `<span class="score ${scoreCls(n)}">${n}%</span>` }
/** The sentence with each word coloured by how it was said last time (plain if never read aloud). */
function saidHtml(text: string, m = progress.spokenMarks?.[text]): string {
  if (!m) return esc(text)
  let i = 0
  return `<span class="said">${text.split(/(\s+)/).map((t) => {
    const n = spokenWords(t).length
    if (!n) return esc(t)
    const part = m.slice(i, i + n); i += n
    const cls = part.includes('r') ? 'miss' : part.includes('o') ? 'near' : part.includes('g') ? 'hit' : ''
    return cls ? `<span class="${cls}">${esc(t)}</span>` : esc(t)
  }).join('')}</span>`
}
const plainWord = (e: Entry) => !/[\s.?!]/.test(e.word)
function hasSound(w: string, id: string): boolean {
  const ids = [id, ...(SOUND_BY_ID.get(id)?.also ?? [])]
  return spokenWords(w).some((x) => soundsIn(x).some((s) => ids.includes(s)))
}

let aloudParts: string[] | null = null // the sentences in the paragraph being read aloud
/** Keep what was said: words for the sound stats, Azure sound scores, the sentence's score and word colours. */
function storeCheck(target: string, ws: string[], ok: boolean[], score: number, azure?: { acc: (number | null)[]; words: AzureWord[] }): void {
  const tm = Date.now()
  progress.speech = [...(progress.speech ?? []), ...ws.map((w, i) => [w, ok[i], tm] as [string, boolean, number])].slice(-5000)
  if (azure) { // Azure: a score per sound of each word said
    const add = azure.words.filter((w) => w.error !== 'Omission' && w.error !== 'Insertion')
      .flatMap((w) => soundScoresOf(w.word, w.accuracy, w.sounds).map(([id, sc]) => [id, sc, tm] as [string, number, number]))
    progress.soundScores = [...(progress.soundScores ?? []), ...add].slice(-5000)
  }
  const spoken = (progress.spoken ??= {}), marks = (progress.spokenMarks ??= {})
  const mark = ok.map((g, i) => (!g ? 'r' : azure && (azure.acc[i] ?? 0) < 80 ? 'o' : 'g')).join('')
  if (aloudParts && aloudParts.length > 1 && aloudParts.join(' ') === target) {
    let i = 0 // each sentence of the paragraph gets its own score
    for (const s of aloudParts) {
      const n = spokenWords(s).length
      marks[s] = mark.slice(i, i + n)
      spoken[s] = azure
        ? Math.round(azure.acc.slice(i, i + n).reduce<number>((a, x) => a + (x ?? 0), 0) / Math.max(1, n))
        : Math.round((100 * ok.slice(i, i + n).filter(Boolean).length) / Math.max(1, n))
      i += n
    }
  } else { spoken[target] = score; marks[target] = mark }
  save(progress)
}
onCheckResult((target, ws, ok, score, azure) => {
  storeCheck(target, ws, ok, score, azure)
  if (location.hash.startsWith('#/speak')) route() // show the new score behind the practice sheet
  else document.querySelectorAll<HTMLElement>('[data-sent]').forEach((el) => { // reader: update the sentences just read
    const i = Number(el.dataset.sent)
    if (curSents[i] && (target === curSents[i].nl || (aloudParts ?? []).includes(curSents[i].nl) || target.includes(curSents[i].nl))) el.outerHTML = sentenceHtml(curSents[i], i)
  })
})

const levels = () => soundLevels(progress.speech ?? [], progress.soundScores ?? [])
function myScore(id: string, lv = levels()): string {
  const st = lv.get(id)
  return st && st.n >= 3 ? `<span class="score ${scoreCls(st.p)}">${st.p}%</span>` : ''
}

function renderSpeak(): void {
  const lv = levels()
  const stats = [...lv].filter(([, v]) => v.n >= 5).sort((a, b) => a[1].p - b[1].p)
  const groups = [...new Set(SOUNDS.map((s) => s.group))]
  app.innerHTML = `
  <main class="page">
    <header class="top"><h1>Speak</h1><p class="sub">Pronunciation practice</p></header>
    ${canCheck() ? '' : '<p class="hint warn">This browser has no speech check, so there are no scores here. Recording yourself and comparing still works. For scores, open the app in Chrome.</p>'}
    <h2 class="group">My sounds</h2>
    <section class="panel" data-mysounds>${stats.length
      ? stats.slice(0, 8).map(([id, v]) => { const p = v.p; return `<a class="srow" href="#/speak/sound/${lessonOf(id)}"><b>${esc(SOUND_NAME[id] ?? id)}</b>
          <span class="sbar"><i class="${scoreCls(p)}" style="width:${p}%"></i></span><span class="pill">${p}% · ${v.n} ${v.azure ? 'scores' : 'words'}</span></a>` }).join('')
        + '<p class="hint">Weakest first. Tap one to practise it.</p>'
      : '<p class="hint">Use "Check me" a few times, here or in Read. Your weakest sounds then show up here.</p>'}</section>
    ${groups.map((g) => `<h2 class="group">${esc(g)}</h2><section class="panel tlist">${SOUNDS.filter((s) => s.group === g).map((s) =>
      `<a class="trow" href="#/speak/sound/${s.id}"><span class="ttext"><b>${esc(s.name)}</b><span>${esc(s.tip.split(':').pop()!.trim().replace(/\.$/, ''))}</span></span>${myScore(s.id, lv)}</a>`).join('')}</section>`).join('')}
    <h2 class="group">Read aloud</h2>
    <section class="panel tlist">${TEXTS.map((t) => {
      const done = t.s.filter((s) => progress.spoken?.[s.nl] !== undefined)
      const avg = done.length ? Math.round(done.reduce((n, s) => n + progress.spoken![s.nl], 0) / done.length) : null
      return `<a class="trow" href="#/speak/read/${t.id}"><span class="ttext"><b>${esc(t.title)}</b><span>${done.length} of ${t.s.length} sentences said</span></span>${avg === null ? '' : `<span class="score ${scoreCls(avg)}">${avg}%</span>`}</a>`
    }).join('')}</section>
    <p class="hint">${azureOn()
      ? 'How scores work: Azure grades each sound you say against a native speaker. Sounds with 5 or more scores use those; the others use the rough estimate (a word the recogniser missed counts against its sounds).'
      : "How scores work: your phone's speech recognition writes down what it heard. A word it missed counts against the sounds in that word. It is rough, but over many words it shows which sounds need work. Signed in (Settings), Azure grades each sound instead."}</p>
  </main>${nav('speak')}`
}

function practiceRow(dutchText: string, en: string, html = esc(dutchText)): string {
  return `<div class="prow"><span class="ttext"><b>${html}</b>${en ? `<span>${esc(en)}</span>` : ''}</span>${badge(dutchText)}<span class="btns">${speakBtn(dutchText)}${micBtn(dutchText)}</span></div>`
}

function renderSound(id: string): void {
  const s = SOUND_BY_ID.get(id)
  if (!s) { location.hash = '#/speak'; return }
  const started = (e: Entry) => isStarted(e.id) ? 0 : 1
  const ws = entries.filter((e) => plainWord(e) && hasSound(e.word, id)).sort((a, b) => started(a) - started(b) || a.order - b.order).slice(0, 10)
  const pool = [...TEXTS.flatMap((t) => t.s.map((x) => [x.nl, x.en])), ...entries.filter((e) => e.exNl).map((e) => [e.exNl, e.exEn])]
  const count = (nl: string) => nl.split(/\s+/).filter((w) => hasSound(w, id)).length
  const sents = [...new Map(pool.map((p) => [p[0], p])).values()].filter(([nl]) => nl.split(/\s+/).length <= 9)
    .map((p) => [p, count(p[0])] as const).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0][0].length - b[0][0].length).slice(0, 6).map(([p]) => p)
  const ids = [id, ...(s.also ?? [])]
  app.innerHTML = `
  <main class="page">
    <header class="study-top"><a class="close" href="#/speak" aria-label="Back">←</a><b>${esc(s.name)}</b><span>${ids.map((id) => myScore(id)).join(' ')}</span></header>
    <section class="panel"><p class="tip">${esc(s.tip)}</p></section>
    ${s.pairs.length ? `<h2 class="group">Pairs: hear the difference</h2><section class="panel tlist">${s.pairs.map(([a, ae, b, be]) => `${practiceRow(a, ae, saidHtml(a))}${practiceRow(b, be, saidHtml(b))}`).join('<hr>')}</section>` : ''}
    <h2 class="group">Words</h2>
    <section class="panel tlist">${ws.map((e) => practiceRow(e.word, e.en, dutchHtml({ ...e, article: '' }))).join('')}</section>
    ${sents.length ? `<h2 class="group">Sentences</h2><section class="panel tlist">${sents.map(([nl, en]) => practiceRow(nl, en, saidHtml(nl))).join('')}</section>` : ''}
  </main>${nav('speak')}`
}

function renderReadAloud(id: string): void {
  const t = TEXTS.find((x) => x.id === id)
  if (!t) { location.hash = '#/speak'; return }
  app.innerHTML = `
  <main class="page">
    <header class="study-top"><a class="close" href="#/speak" aria-label="Back">←</a><b>${esc(t.title)}</b><span></span></header>
    <section class="panel">
      <div class="chips">${(['sentence', 'paragraph'] as const).map((c) => `<button class="chip ${progress.settings.aloudChunk === c ? 'on' : ''}" data-act="aloud-chunk" data-val="${c}">${c === 'sentence' ? 'Sentence' : 'Paragraph'}</button>`).join('')}</div>
      ${canCheck() ? toggle('aloudAuto', 'Hands-free', 'Listens as soon as the text shows and goes on by itself. Stops when it hears nothing.') : ''}
      <button class="btn primary" data-act="aloud" data-id="${t.id}">${t.s.some((s) => progress.spoken?.[s.nl] !== undefined) ? 'Go on reading aloud' : 'Start reading aloud'}</button>
    </section>
    <section class="panel tlist">${t.s.map((s) => practiceRow(s.nl, s.en, saidHtml(s.nl))).join('')}</section>
    <p class="hint">${progress.settings.aloudChunk === 'paragraph' ? 'Two or three sentences at a time; small pauses between them are fine.' : 'One sentence at a time.'} Each sentence keeps its last score.</p>
  </main>${nav('speak')}`
}

/** The text in parts: single sentences, or paragraphs of 2-3 sentences (up to about 30 words). */
function aloudChunks(t: Text): string[][] {
  if (progress.settings.aloudChunk !== 'paragraph') return t.s.map((s) => [s.nl])
  const out: string[][] = []
  for (const s of t.s) {
    const cur = out[out.length - 1], n = (x: string[]) => x.join(' ').split(/\s+/).length
    if (cur && cur.length < 3 && n([...cur, s.nl]) <= 30) cur.push(s.nl)
    else out.push([s.nl])
  }
  return out
}

function aloud(t: Text, i: number): void {
  const chunks = aloudChunks(t)
  if (i >= chunks.length) { aloudParts = null; toast('Text done! Scores are next to each sentence.'); return }
  aloudParts = chunks[i]
  const what = chunks[i].length > 1 ? 'part' : 'sentence'
  openPractice(chunks[i].join(' '), say, { label: i + 1 < chunks.length ? `Next ${what} (${i + 2}/${chunks.length}) →` : 'Done', go: () => aloud(t, i + 1) }, progress.settings.aloudAuto,
    { prev: i > 0 ? () => aloud(t, i - 1) : undefined, next: i + 1 < chunks.length ? () => aloud(t, i + 1) : undefined, pos: `${i + 1} / ${chunks.length}` })
}

/** A mic button: practise its text, with arrows to the other texts of the same list (sentences of a text, words of a lesson). */
function openMic(el: HTMLElement): void {
  aloudParts = null
  const box = el.closest('.sheet') ? null : el.closest('main')
  const list = box ? [...box.querySelectorAll<HTMLElement>('[data-mic]')].filter((m) => !m.closest('.sheet')).map((m) => m.dataset.mic!)
    : el.closest('.reader') && el.closest('.sheet-sent') ? curSents.map((x) => x.nl) : []
  const at = (i: number): void => openPractice(list[i], say, null, false, {
    prev: i > 0 ? () => at(i - 1) : undefined, next: i + 1 < list.length ? () => at(i + 1) : undefined, pos: `${i + 1} / ${list.length}`,
  })
  const i = list.indexOf(el.dataset.mic!)
  if (list.length > 1 && i >= 0) at(i)
  else openPractice(el.dataset.mic!, say)
}

// ---------- settings ----------
type Key = keyof Settings
function chips(name: Key, values: (number | string)[], label: (v: any) => string = String): string {
  const cur = progress.settings[name]
  return `<div class="chips">${values.map((v) => `<button class="chip ${v === cur ? 'on' : ''}" data-set="${name}" data-val="${v}">${label(v)}</button>`).join('')}</div>`
}
/** A slider over a list of allowed values; the label next to it updates while dragging. */
function slider(name: Key, values: number[], label: (v: number) => string = String): string {
  const cur = progress.settings[name] as number
  let i = values.indexOf(cur)
  if (i < 0) i = values.reduce((b, v, j) => (Math.abs(v - cur) < Math.abs(values[b] - cur) ? j : b), 0)
  return `<div class="slider"><input type="range" min="0" max="${values.length - 1}" step="1" value="${i}"
    data-slide="${name}" data-values='${JSON.stringify(values)}' data-labels='${esc(JSON.stringify(values.map(label)))}'>
    <output>${label(values[i])}</output></div>`
}
const range = (a: number, b: number, step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => +(a + i * step).toFixed(2))
function toggle(name: Key, title: string, sub: string): string {
  return `<label class="toggle"><span><b>${title}</b><small>${sub}</small></span>
    <input type="checkbox" data-toggle="${name}" ${progress.settings[name] ? 'checked' : ''}><i></i></label>`
}
function stepsInput(name: Key, title: string, sub: string): string {
  return `<label class="field"><span><b>${title}</b><small>${sub}</small></span>
    <input type="text" data-steps="${name}" value="${esc(String(progress.settings[name]))}" inputmode="text" autocomplete="off"></label>`
}
const item = (title: string, sub: string, body: string) => `<div class="item"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}${body}</div>`
const section = (title: string, body: string, open = false) =>
  `<details class="panel sect" ${open ? 'open' : ''}><summary><h2>${title}</h2></summary><div class="sect-body">${body}</div></details>`

function renderSettings(): void {
  const v = voiceName()
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const days = (x: number) => (x >= 36500 ? 'No limit' : x >= 365 ? `${+(x / 365).toFixed(1)} y` : `${Math.round(x / 30)} mo`)
  app.innerHTML = `
  <main class="page">
    <header class="top"><h1>Settings</h1></header>
    ${section('Daily limits', `
      ${item('New cards a day, each way', '20 = 20 new words, and up to 20 new English → Dutch cards on days you add them. Each new one brings a few reviews over the next weeks.', slider('newPerDay', range(1, 50)))}
      ${item('Reviews a day at most, each way', '50 = up to 50 Dutch → English, and up to 50 English → Dutch on days you add them. The rest waits.', slider('maxReviews', [10, 20, 25, 30, 40, ...range(50, 200, 25), 0], (x) => (x ? String(x) : 'No limit')))}
      ${toggle('newIgnoreReviewLimit', 'New words ignore the review limit', 'Off: new words stop when the review limit is reached')}`, true)}
    ${section('New cards', `
      ${stepsInput('learningSteps', 'Learning steps', 'When a new word comes back on the same day, e.g. "1m 10m". After the last step FSRS plans the days. Keep steps under a day.')}
      ${item('Order of new words', '', chips('newOrder', ['pack', 'random'], (x) => (x === 'pack' ? 'Most useful first' : 'Random')))}
      ${toggle('reverse', 'English → Dutch cards', 'Once you know a word, also practise it the other way: on Home you add them to a day')}`)}
    ${section('Lapses (forgotten words)', `
      ${stepsInput('relearningSteps', 'Relearning steps', 'When a forgotten word comes back on the same day, e.g. "10m".')}
      ${item('Leech threshold', 'A word you forgot this many times is marked as a leech.', slider('leechThreshold', range(3, 20)))}
      ${item('Leech action', '', chips('leechAction', ['tag', 'suspend'], (x) => (x === 'tag' ? 'Mark only' : 'Mark and pause')))}`)}
    ${section('Display order', `
      ${item('New and review cards', '', chips('newReviewOrder', ['mix', 'after', 'before'], (x) => ({ mix: 'Mixed', after: 'New after reviews', before: 'New first' })[x as string]!))}
      ${item('Review order', '"Most at risk" shows the words you are closest to forgetting first.', chips('reviewSort', ['risk', 'due', 'random'], (x) => ({ risk: 'Most at risk first', due: 'Due date', random: 'Random' })[x as string]!))}
      ${toggle('burySiblings', 'Bury siblings', 'Do not show both directions of a word on the same day')}`)}
    ${section('FSRS (memory model)', `
      ${item('Desired retention', 'How sure you want to be of remembering a word when it comes back. Higher means more reviews: 90% is the usual choice.', slider('desiredRetention', range(0.7, 0.97, 0.01), pct))}
      ${item('Maximum interval', 'The longest gap between two reviews.', slider('maxInterval', [30, 60, 90, 180, 365, 730, 1095, 1825, 3650, 36500], days))}`)}
    ${section('Busy days', `
      ${toggle('autoReduceNew', 'Fewer new words after missed days', 'With more than 50 reviews waiting: half the new words; more than 100: none, until you catch up')}
      ${item('Quick session', 'Only the cards you are most likely to forget.', slider('quickMinutes', range(1, 30), (x) => `${x} min`))}
      ${item('New day starts at', 'Late-night study still counts for the day before.', slider('dayStartHour', range(0, 12), (x) => `${String(x).padStart(2, '0')}:00`))}`)}
    ${section('Audio', `
      ${toggle('autoplay', 'Play audio automatically', 'Say the Dutch word when a card appears')}
      ${toggle('slowVoice', 'Slow voice', 'Speak more slowly')}
      ${toggle('practiceMic', 'Mic on study cards', 'Practise saying words while you study. Read and Speak always have the mic.')}
      <p class="hint" data-test="voice">${recordedCount() ? `Voice: recorded Dutch voice for all ${recordedCount()} words and sentences, also offline. Books: the same voice, made as you listen when signed in (kept for offline), otherwise the phone's voice.` : `Voice: ${v ? esc(v) : 'no Dutch voice found on this device. Install one in your phone settings (Text-to-speech, Dutch).'}`}</p>
      <button class="btn" data-say="Hoe gaat het met je?">Test the voice</button>`)}
    ${recordedCount() && canKeepOffline() ? section('Downloads for offline', `
      <p class="hint">Voices to play without internet. Played ones are kept anyway.</p>
      <div class="dl-list">${[...voicePacks(), packAll()].map((k) => `<div class="dl-pack ${k.id === 'all' ? 'dl-all' : ''}" data-pack="${k.id}">
        <span class="dl-name"><b>${esc(k.name)}</b><small data-dl-text>${mbOf(k.urls.length)} MB</small></span>
        <button class="btn small" data-act="dl-voices" data-pack="${k.id}">Get</button>
        <progress data-dl-bar max="1" value="0"></progress></div>`).join('')}</div>`) : ''}
    ${cloud.configured() ? section('Account and sync', accountHtml(), cloud.signedIn() && cloud.isApproved() === false) : ''}
    ${section('Backup', `
      <p class="hint">${cloud.signedIn() && cloud.isApproved() ? 'Your progress is synced to your account. A backup file is still a good extra copy.' : 'Your progress is saved on this device only. Download a backup now and then, and to move to a new phone.'}</p>
      <button class="btn" data-act="export">Download backup</button>
      <label class="btn file">Restore from backup<input type="file" accept="application/json,.json" data-import hidden></label>
      <button class="btn" data-act="defaults">Reset settings to default</button>
      <button class="btn danger" data-act="reset">Delete all progress</button>`)}
  </main>${nav('settings')}`
  if (document.querySelector('[data-dl-text]')) void dlRefresh()
}

// ---------- downloads for offline ----------
// Voices come in packs: the words of each level (with their example sentences), and the reading texts
// and sound lessons. 'all' is every voice.
type VoicePack = { id: string; name: string; urls: string[] }
let packList: VoicePack[] | null = null
function voicePacks(): VoicePack[] {
  if (packList) return packList
  packList = LEVELS.map((L) => {
    const es = entries.filter((e) => e.level === L)
    return { id: L, name: `${L} words`, urls: voiceUrls(es.flatMap((e) => [dutch(e), e.exNl].filter(Boolean))) }
  })
  const inPacks = new Set(packList.flatMap((k) => k.urls))
  packList.push({ id: 'read', name: 'Texts and sounds', urls: allVoiceUrls().filter((u) => !inPacks.has(u)) })
  return packList
}
const packAll = (): VoicePack => ({ id: 'all', name: 'Everything', urls: allVoiceUrls() })
const packOf = (id: string) => [...voicePacks(), packAll()].find((k) => k.id === id)!
let dl: { stop: boolean; pack: string } | null = null // a download running
const MB_PER_VOICE = 0.0134 // average file size
const mbOf = (n: number) => Math.max(1, Math.round(n * MB_PER_VOICE))
function dlShow(id: string, have: number, total: number): void {
  const row = document.querySelector<HTMLElement>(`.dl-pack[data-pack="${id}"]`)
  if (!row) return
  const t = row.querySelector('[data-dl-text]'), bar = row.querySelector<HTMLProgressElement>('[data-dl-bar]')
  const mine = dl?.pack === id, full = have >= total
  if (bar) { bar.max = total || 1; bar.value = have }
  row.classList.toggle('part', have > 0 && !full || mine)
  if (t) t.innerHTML = mine ? `${Math.round((100 * have) / Math.max(1, total))}%…`
    : full ? `✓ ${mbOf(total)} MB <button class="linkbtn" data-act="dl-remove" data-pack="${id}">remove</button>`
    : have ? `${mbOf(total - have)} of ${mbOf(total)} MB to get <button class="linkbtn" data-act="dl-remove" data-pack="${id}">remove</button>` : `${mbOf(total)} MB`
  const b = row.querySelector<HTMLButtonElement>('[data-act=dl-voices]')
  if (b) { b.textContent = mine ? 'Stop' : full ? 'Saved' : 'Get'; b.disabled = (!!dl && !mine) || (!dl && full) }
}
async function dlRefresh(): Promise<void> {
  const saved = await savedVoiceUrls()
  for (const k of [...voicePacks(), packAll()]) dlShow(k.id, k.urls.filter((u) => saved.has(u)).length, k.urls.length)
}
async function dlStart(id: string): Promise<void> {
  if (dl) { if (dl.pack === id) dl.stop = true; return }
  if (!navigator.onLine) { toast('You are offline. Connect to download.'); return }
  const me = (dl = { stop: false, pack: id })
  await dlRefresh() // the other packs wait while this one downloads
  const ok = await downloadVoices((h, t) => dlShow(id, h, t), () => me.stop, packOf(id).urls).catch(() => false)
  dl = null
  await dlRefresh()
  if (!me.stop) toast(ok ? `${packOf(id).name}: voices saved for offline` : 'Some voices did not download. Try again later.')
}

let loginEmail = '', linkSent = false
function accountHtml(): string {
  if (!cloud.signedIn()) return `
    <p class="hint">Sign in to keep your progress on all your devices and to get sound-by-sound pronunciation scores.</p>
    <label class="item"><b>Email</b><input type="email" data-login-email value="${esc(loginEmail)}" autocomplete="email" inputmode="email" placeholder="you@example.com"></label>
    <button class="btn primary" data-act="cloud-link">${linkSent ? 'Send again' : 'Email me a sign-in link'}</button>
    ${linkSent ? `<p class="hint">Sent. Open the link on this device. If the email shows a code, you can type it here instead:</p>
      <label class="item"><b>Code</b><input type="text" data-login-code inputmode="numeric" autocomplete="one-time-code" maxlength="10"></label>
      <button class="btn" data-act="cloud-code">Sign in with the code</button>` : ''}
    ${cloud.googleOn() ? '<button class="btn" data-act="cloud-google">Sign in with Google</button>' : ''}`
  const ok = cloud.isApproved()
  const at = new Date(lastSync), sameDay = at.toDateString() === new Date().toDateString()
  const when = lastSync ? `Last synced ${sameDay ? 'today' : at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` : 'Not synced yet.'
  return `
    <p class="hint" data-test="account">Signed in as <b>${esc(cloud.email() ?? '')}</b>.</p>
    ${ok === false ? '<p class="hint warn">This account is not approved yet, so nothing is synced. Ask the app owner to add your email.</p>'
      : ok === null ? '<p class="hint">Checking your account…</p>'
      : `<p class="hint" data-test="sync">${syncErr ? `Sync problem: ${esc(syncErr)}` : esc(when)}</p><button class="btn" data-act="cloud-sync">Sync now</button>`}
    <button class="btn" data-act="cloud-out">Sign out</button>`
}

// ---------- sync ----------
// Pull the cloud copy, merge it with this device (merge.ts), push the result. Never during a study session or practice.
let lastSync = Number(localStorage.getItem('dutch.lastSync')) || 0, syncErr = '', syncing = false, syncTimer = 0
const canSync = () => cloud.signedIn() && cloud.isApproved() === true && navigator.onLine
function syncSoon(ms = 20_000): void {
  if (!canSync()) return
  clearTimeout(syncTimer)
  syncTimer = window.setTimeout(() => void syncNow(), ms)
}
async function syncNow(): Promise<void> {
  if (!canSync()) return
  if (session || practiceOpen()) return syncSoon(30_000) // busy: try again later
  if (syncing) return
  syncing = true
  clearTimeout(syncTimer)
  try {
    const pulled = await cloud.pull()
    const remote = pulled ? migrate(pulled) : null // an older app version may have saved it
    const before = JSON.stringify(progress)
    const merged = mergeProgress(progress, remote)
    progress = merged
    save(progress, true)
    await cloud.push(merged)
    lastSync = Date.now(); localStorage.setItem('dutch.lastSync', String(lastSync))
    syncErr = ''
    if (JSON.stringify(progress) !== before) {
      await applySettings()
      const h = location.hash || '#/'
      if (!session && !practiceOpen() && !pickOpen() && (h === '#/' || h.startsWith('#/progress') || h.startsWith('#/words') || h.startsWith('#/speak'))) route()
      else if (h === '#/read') void showBooks()
    }
  } catch (e) {
    syncErr = (e as Error).message || 'failed'
  } finally {
    syncing = false
  }
  if (location.hash.startsWith('#/settings')) rerenderSettings()
}
function rerenderSettings(): void {
  const sects = () => [...document.querySelectorAll<HTMLDetailsElement>('details.sect')]
  const nameOf = (d: HTMLDetailsElement) => d.querySelector('summary')!.textContent!
  const open = new Map(sects().map((d) => [nameOf(d), d.open])) // by name: a section can appear (Downloads, once the voices are known)
  const typed = document.querySelector<HTMLInputElement>('[data-login-code]')?.value ?? ''
  const mail = document.querySelector<HTMLInputElement>('[data-login-email]')?.value
  renderSettings()
  if (open.size) for (const d of sects()) d.open = open.get(nameOf(d)) ?? false
  const m = document.querySelector<HTMLInputElement>('[data-login-email]')
  if (m && mail) m.value = mail
  const c = document.querySelector<HTMLInputElement>('[data-login-code]')
  if (c) c.value = typed
}
onSave(() => syncSoon())
let saveWarned = 0
onSaveFail(() => {
  if (Date.now() - saveWarned < 600_000) return
  saveWarned = Date.now()
  toast(canSync() ? 'This device has no room left to save your progress. It still syncs to your account.' : 'This device has no room left to save your progress. Download a backup in Settings.')
})
cloud.onChange(() => {
  if (canSync()) void syncNow()
  if (location.hash.startsWith('#/settings')) rerenderSettings()
})
setScorer({ ready: () => canSync(), score: cloud.score })
document.addEventListener('visibilitychange', () => {
  if (document.hidden || Date.now() - lastSync > 60_000) void syncNow() // leaving: send; coming back: fetch the other device's work
})
window.addEventListener('online', () => void syncNow())

function exportBackup(): void {
  const blob = new Blob([JSON.stringify(progress)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `language-learning-dutch-${dayKey(now())}.json`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

// ---------- routing and events ----------
function route(): void {
  const h = location.hash || '#/'
  session = null
  if (player.on) plStop()
  if (ra.open) raEnd()
  if (h.startsWith('#/settings')) return rerenderSettings() // a late hashchange at startup can draw it twice: keep opened sections open
  if (h.startsWith('#/words')) return renderWords()
  if (h.startsWith('#/progress')) return renderProgress()
  if (h.startsWith('#/read/')) { readOpen.clear(); return renderText(decodeURIComponent(h.slice(7))) }
  const bw = h.match(/^#\/book\/([^/]+)\/words/)
  if (bw) { void renderBookWords(bw[1]); return }
  const bm = h.match(/^#\/book\/([^/]+)(?:\/(\d+))?/)
  if (bm) { readOpen.clear(); void (bm[2] === undefined ? renderBook(bm[1]) : renderChapter(bm[1], Number(bm[2]))); return }
  if (h.startsWith('#/read')) return renderReadList()
  if (h.startsWith('#/speak/sound/')) return renderSound(decodeURIComponent(h.slice(14)))
  if (h.startsWith('#/speak/read/')) return renderReadAloud(decodeURIComponent(h.slice(13)))
  if (h.startsWith('#/speak')) return renderSpeak()
  renderHome()
}

app.addEventListener('click', async (ev) => {
  const el = (ev.target as HTMLElement).closest<HTMLElement>('[data-act],[data-grade],[data-say],[data-mic],[data-set],[data-filter],[data-wlevel],[data-wkind],[data-pause],[data-unflag],[data-w],[data-sent],[data-ps]')
  if (!el) return
  if (el.dataset.w) {
    ev.stopPropagation()
    const ps = el.closest<HTMLElement>('[data-ps],[data-sheet-si]')
    const si = ps ? Number(ps.dataset.ps ?? ps.dataset.sheetSi) : undefined
    return showWord(el.dataset.w, el.dataset.form ?? '', si)
  }
  if (el.dataset.ps !== undefined) return showSentence(Number(el.dataset.ps))
  if (el.dataset.sent !== undefined) { // tap a sentence: show or hide its English
    const i = Number(el.dataset.sent)
    readOpen.has(i) ? readOpen.delete(i) : readOpen.add(i)
    if (curSents[i]?.en) el.outerHTML = sentenceHtml(curSents[i], i)
    return
  }
  if (el.dataset.say !== undefined) { ev.stopPropagation(); if (player.on) plStop(); say(el.dataset.say); return }
  if (el.dataset.mic !== undefined) { ev.stopPropagation(); if (player.on) plStop(); return openMic(el) }
  if (el.dataset.grade) return answer(Number(el.dataset.grade))
  if (el.dataset.filter) { wordFilter = el.dataset.filter as WordFilter; wordShown = 100; return renderWords() }
  if (el.dataset.wlevel) { wordLevel = el.dataset.wlevel; wordShown = 100; return renderWords() }
  if (el.dataset.wkind) { wordKind = el.dataset.wkind as typeof wordKind; wordShown = 100; return renderWords() }
  if (el.dataset.pause) return togglePause(el.dataset.pause)
  if (el.dataset.unflag) { setFlag(el.dataset.unflag, ''); return renderWords() }
  if (el.dataset.set) {
    const k = el.dataset.set as Key
    const raw = el.dataset.val!
    ;(progress.settings as any)[k] = typeof defaultSettings[k] === 'number' ? Number(raw) : raw
    progress.settingsAt = Date.now(); save(progress)
    await applySettings()
    return rerenderSettings()
  }
  const t = now()
  switch (el.dataset.act) {
    case 'home': session = null; location.hash = '#/'; return renderHome()
    case 'study': return startSession('normal')
    case 'quick': return startSession('quick')
    case 'extra':
    case 'extra-study': // add English to Dutch to today's list (or take it out again)
      day(progress, dayKey(t)).extra = extraOn(progress, t) && el.dataset.act === 'extra' ? -Date.now() : Date.now()
      save(progress)
      return el.dataset.act === 'extra' ? renderHome() : startSession('normal')
    case 'reveal': return reveal()
    case 'undo': return undo()
    case 'more':
    case 'more-study':
      day(progress, dayKey(t)).extraNew += Number(el.dataset.n ?? 10)
      save(progress)
      return el.dataset.act === 'more' ? renderHome() : startSession('normal')
    case 'words-more': wordShown += 200; document.querySelector('[data-wlist]')!.innerHTML = wordRows(); return
    case 'pick': return void openPicker()
    case 'pick-close': return renderHome()
    case 'pick-set': return void pickSource(el.dataset.from!, el as HTMLButtonElement)
    case 'export': return exportBackup()
    case 'dl-voices': return dlStart(el.dataset.pack ?? 'all')
    case 'dl-remove': {
      const k = packOf(el.dataset.pack ?? 'all')
      if (!confirm(`Remove the saved voices of "${k.name}" from this device? They play online, and download again when you ask.`)) return
      await removeVoices(k.id === 'all' ? undefined : k.urls)
      return dlRefresh()
    }
    case 'cloud-link': {
      loginEmail = document.querySelector<HTMLInputElement>('[data-login-email]')?.value.trim() ?? ''
      if (!/^\S+@\S+\.\S+$/.test(loginEmail)) { toast('Type your email first.'); return }
      el.setAttribute('disabled', '')
      const err = await cloud.sendLink(loginEmail)
      if (err) { el.removeAttribute('disabled'); toast(err); return }
      linkSent = true
      return rerenderSettings()
    }
    case 'cloud-code': {
      const code = document.querySelector<HTMLInputElement>('[data-login-code]')?.value.replace(/\s/g, '') ?? ''
      if (!code) { toast('Type the code from the email.'); return }
      const err = await cloud.verifyCode(loginEmail, code)
      if (err) { toast(err); return }
      linkSent = false
      toast('Signed in')
      return rerenderSettings()
    }
    case 'cloud-google': { const err = await cloud.signInGoogle(); if (err) toast(err); return }
    case 'cloud-sync': await syncNow(); if (!syncErr) toast('Synced'); return
    case 'cloud-out':
      if (!confirm('Sign out? Your progress stays on this device.')) return
      await cloud.signOut()
      return rerenderSettings()
    case 'read-en': {
      readShowEn = !readShowEn
      readShowEn ? localStorage.setItem('dutch.readEn', '1') : localStorage.removeItem('dutch.readEn')
      readOpen.clear()
      return rerenderReader()
    }
    case 'read-view': {
      readLines() ? localStorage.removeItem('dutch.readView') : localStorage.setItem('dutch.readView', 'lines')
      return rerenderReader()
    }
    case 'fc': {
      const i = Number(el.dataset.i), t = now(), plan = weekPlan(computeToday(progress, entries, t), computeToday(progress, entries, t, 'extra'), t)
      document.querySelectorAll('.bar.sel').forEach((b) => b.classList.remove('sel'))
      el.classList.add('sel')
      document.querySelector('[data-fc-detail]')!.innerHTML = planText(plan[i], i)
      return
    }
    case 'pl-play': return player.on ? plStop() : void plRun()
    case 'pl-prev': return plGo(player.i - 1)
    case 'pl-next': return plGo(player.i + 1)
    case 'pl-slow':
      progress.settings.slowVoice = !progress.settings.slowVoice
      progress.settingsAt = Date.now(); save(progress)
      el.classList.toggle('on', progress.settings.slowVoice)
      return
    case 'ra-open': {
      const at = aloudAt[player.page]
      return raOpen(at !== undefined && at < curSents.length ? at : player.i)
    }
    case 'ra-go': return void raRun()
    case 'ra-stop': ra.on = false; return
    case 'ra-close': raEnd(); raRefresh(curSents.map((_, i) => i)); return raBar()
    case 'ra-from':
      document.querySelector<HTMLElement>('[data-sheet]')!.hidden = true
      return raOpen(Number(el.dataset.si))
    case 'play-from':
      document.querySelector<HTMLElement>('[data-sheet]')!.hidden = true
      player.i = Number(el.dataset.si)
      return void plRun()
    case 'sheet-en': {
      el.classList.toggle('on')
      const en = el.closest('.sheet-sent')?.querySelector<HTMLElement>('.en')
      if (en) en.hidden = !en.hidden
      return
    }
    case 'aloud': {
      const t = TEXTS.find((x) => x.id === el.dataset.id)!
      const first = aloudChunks(t).findIndex((c) => c.some((s) => progress.spoken?.[s] === undefined))
      return aloud(t, first < 0 ? 0 : first)
    }
    case 'aloud-chunk':
      progress.settings.aloudChunk = el.dataset.val as Settings['aloudChunk']
      progress.settingsAt = Date.now()
      save(progress)
      return route()
    case 'book-fold': // the browser opens or closes the group itself; this only remembers it
      localStorage.setItem('dutch.bookFold', JSON.stringify({ ...bookFold(), [el.dataset.s!]: !(el.parentElement as HTMLDetailsElement).open }))
      return
    case 'book-state':
      setBookState(el.dataset.id!, el.dataset.s as BookState)
      el.parentElement!.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === el))
      return
    case 'book-done':
      setBookState(el.dataset.id!, 'done')
      toast('Finished. Well done!')
      location.hash = '#/read'
      return
    case 'book-del': {
      const id = el.dataset.id!
      if (!confirm('Delete this book from this device?')) return
      await deleteBook(id); bookCache = null
      const inLib = cloud.libraryOn() && (await cloud.libraryList().catch(() => [])).some((b) => b.id === id)
      if (inLib && confirm('Also delete it from your library, for all your devices? (Cancel keeps it there.)'))
        await cloud.libraryDelete(id).then(() => toast('Deleted from your library too')).catch((e) => toast(`Could not delete it from your library: ${(e as Error).message}`))
      location.hash = '#/read'
      return
    }
    case 'lib-get': {
      const id = el.dataset.id!
      el.textContent = '…'; (el as HTMLButtonElement).disabled = true
      try {
        const b = await unpackBook(await cloud.libraryGet(id))
        await saveBook(b)
        toast(`"${b.title}" is now on this device`)
        location.hash = `#/book/${b.id}`
      } catch (e) {
        toast(`Could not get the book: ${(e as Error).message}`)
        void showBooks()
      }
      return
    }
    case 'lib-save': {
      el.textContent = 'Saving…'; (el as HTMLButtonElement).disabled = true
      const inLib = new Set((libCache ?? []).map((b) => b.id))
      let n = 0, err = ''
      for (const m of await listBooks()) {
        if (inLib.has(m.id)) continue
        const b = await getBook(m.id)
        if (b) await cloud.libraryPut(b, await packBook(b)).then(() => n++).catch((e) => { err = (e as Error).message })
      }
      toast(err ? `Saved ${n}; some failed: ${err}` : `Saved ${n} to your library`)
      void showBooks()
      return
    }
    case 'sheet-close': document.querySelector<HTMLElement>('[data-sheet]')!.hidden = true; return
    case 'bw-q': {
      queueWord(el.dataset.id!)
      el.outerHTML = '<span class="pill p-learning">next ✓</span>'
      return
    }
    case 'bw-top': {
      if (!bookCache) return
      const ids = bookTodo(bookWordList(bookCache.sents).counts).slice(0, 20).map(([r]) => r.slice(2))
      progress.queued = [...ids, ...(progress.queued ?? []).filter((x) => !ids.includes(x))]
      save(progress)
      toast(`These ${ids.length} words come first in your new words.`)
      const y = scrollY
      await renderBookWords(bookCache.book.id)
      scrollTo(0, y)
      return
    }
    case 'bw-more': {
      if (!bookCache) return
      const k = el.dataset.k as 'pack' | 'dict'
      bwShow[k] += 50
      const y = scrollY
      await renderBookWords(bookCache.book.id)
      scrollTo(0, y)
      return
    }
    case 'queue': {
      const id = el.dataset.id!
      queueWord(id)
      return showWord(`e:${id}`, byId.get(id)!.word)
    }
    case 'flag': {
      ev.stopPropagation()
      const { entry } = currentInfo()
      const msg = prompt(`What is wrong with "${dutch(entry)}"? (translation, de/het, example...)`, progress.flags?.[entry.id] ?? '')
      if (msg === null) return
      setFlag(entry.id, msg.trim())
      toast(msg.trim() ? 'Reported. Find it under Words → Reported.' : 'Report removed')
      return renderCard()
    }
    case 'copyflags': {
      const text = Object.entries(progress.flags ?? {}).map(([id, m]) => { const e = byId.get(id); return e ? `${dutch(e)} = ${e.en}: ${m}` : `${id}: ${m}` }).join('\n')
      try { await navigator.clipboard.writeText(text); toast('Copied. Paste it in your chat with Claude.') }
      catch { prompt('Copy this list:', text) }
      return
    }
    case 'defaults':
      if (confirm('Reset all settings to their defaults? Your progress stays.')) {
        progress.settings = { ...defaultSettings }
        progress.settingsAt = Date.now(); save(progress)
        await applySettings()
        renderSettings()
      }
      return
    case 'reset':
      if (confirm(cloud.signedIn() ? 'Delete all progress, on this device and in your account (all synced devices)? This cannot be undone.' : 'Delete all progress on this device? This cannot be undone.')) {
        progress = reset()
        await applySettings()
        renderSettings()
      }
      return
  }
})

app.addEventListener('change', async (ev) => {
  const el = ev.target as HTMLInputElement
  if (el.dataset.toggle) {
    ;(progress.settings as any)[el.dataset.toggle] = el.checked
    progress.settingsAt = Date.now(); save(progress)
  } else if (el.dataset.slide) {
    ;(progress.settings as any)[el.dataset.slide] = JSON.parse(el.dataset.values!)[Number(el.value)]
    progress.settingsAt = Date.now(); save(progress)
    await applySettings()
  } else if (el.dataset.steps) {
    if (!STEPS_RE.test(el.value)) {
      el.classList.add('bad')
      toast('Steps look like "1m 10m": numbers with m (minutes), h (hours) or d (days).')
      return
    }
    el.classList.remove('bad')
    ;(progress.settings as any)[el.dataset.steps] = el.value.trim().replace(/\s+/g, ' ')
    progress.settingsAt = Date.now(); save(progress)
    await applySettings()
    toast('Saved')
  } else if (el.dataset.bookFile !== undefined && el.files?.[0]) {
    const file = el.files[0]
    toast(`Opening ${file.name}…`)
    try {
      const book = await readBookFile(file)
      await saveBook(book)
      let where = ''
      if (cloud.libraryOn()) {
        toast(`Saving "${book.title}" to your library…`)
        where = await cloud.libraryPut(book, await packBook(book)).then(() => ', saved to your library').catch((e) => ` (not in your library: ${(e as Error).message})`)
      }
      toast(`Imported "${book.title}": ${book.chapters.length} chapters${where}`)
      location.hash = `#/book/${book.id}`
    } catch (e) {
      toast(`Could not open this book: ${(e as Error).message}`)
    }
  } else if (el.dataset.import !== undefined && el.files?.[0]) {
    const text = await el.files[0].text()
    const synced = cloud.signedIn()
    if (!confirm(synced ? 'Replace your progress with this backup, on this device and in your account (all synced devices)? Anything you did after the backup is lost.' : 'Replace the progress on this device with this backup?')) return
    const p = restore(text, synced)
    if (!p) { toast('That file is not a backup from this app.'); return }
    progress = p
    await applySettings()
    toast('Backup restored')
    renderSettings()
  }
})

app.addEventListener('input', (ev) => {
  const el = ev.target as HTMLInputElement
  if (el.dataset.slide) {
    el.nextElementSibling!.textContent = JSON.parse(el.dataset.labels!)[Number(el.value)]
    return
  }
  if (el.dataset.search !== undefined) {
    wordSearch = el.value; wordShown = 100
    document.querySelector('[data-wlist]')!.innerHTML = wordRows()
  }
})

document.addEventListener('keydown', (ev) => {
  if (!session?.current || practiceOpen()) return
  if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); reveal() }
  else if (['1', '2', '3', '4'].includes(ev.key) && !(ev.key === '4' && easyLocked(currentInfo().card))) answer(Number(ev.key))
  else if (ev.key === 'z' && (ev.ctrlKey || ev.metaKey)) undo()
})

applySettings().then(() => {
  window.addEventListener('hashchange', route) // only once the scheduler is ready
  route()
  void cloud.init().then((err) => { if (err) toast(`Sign-in: ${err}`) })
  setRemoteVoice(cloud.configured() ? cloud.tts : null) // books: Fenna's voice from the server when signed in
  initSpeech().then(() => { if (location.hash.startsWith('#/settings')) rerenderSettings() }) // show the recorded voice once loaded (sections stay open)
})
