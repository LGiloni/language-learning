// Pronunciation practice: record yourself and play it back next to the Dutch voice (works offline),
// and, where the browser has speech recognition (Chrome on Android, Edge; needs internet), check which words it understood.
// The practice sheet lives outside #app, so it stays open over the study card or the reader.

import { type Capture, recordUntilQuiet } from './wav'

type Rec = { start(): void; stop(): void; abort(): void; lang: string; interimResults: boolean; maxAlternatives: number; continuous: boolean
  onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null }

const W = window as any
export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'

// Azure scoring (signed in and approved, online): grades each word and sound instead of only 'heard or not'.
export type AzureWord = { word: string; accuracy: number; error: string; sounds: number[] }
export type AzureResult = { status: string; heard: string; score?: number; accuracy?: number; fluency?: number; completeness?: number; words: AzureWord[] }
type Scorer = { ready: () => boolean; score: (text: string, wav: Blob) => Promise<AzureResult> }
let scorer: Scorer | null = null
export function setScorer(s: Scorer | null): void { scorer = s }
export const azureOn = () => !!scorer?.ready() && canRecord() && typeof AudioContext !== 'undefined'
/** Azure scores for a recording of the text (the reader's read-aloud mode). */
export const scoreWav = (text: string, wav: Blob) => scorer!.score(text, wav)
export const canCheck = () => !!(W.SpeechRecognition || W.webkitSpeechRecognition) || azureOn()

const MIC = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 14a3 3 0 0 0 3-3V5a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-3.1A7 7 0 0 0 19 11h-2z"/></svg>`
const escH = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const micBtn = (text: string) =>
  canRecord() || canCheck() ? `<button class="speak mic" data-mic="${escH(text)}" aria-label="Practise saying it">${MIC}</button>` : ''

// ---------- comparing words ----------
const ONES = ['nul', 'een', 'twee', 'drie', 'vier', 'vijf', 'zes', 'zeven', 'acht', 'negen', 'tien', 'elf', 'twaalf', 'dertien', 'veertien', 'vijftien', 'zestien', 'zeventien', 'achttien', 'negentien']
const TENS = ['', '', 'twintig', 'dertig', 'veertig', 'vijftig', 'zestig', 'zeventig', 'tachtig', 'negentig']
/** Recognisers often write numbers as digits: 7 -> zeven, 21 -> eenentwintig. */
function numberWords(n: number): string {
  if (n < 20) return ONES[n]
  if (n < 100) { const o = n % 10, t = TENS[Math.floor(n / 10)]; return o ? `${ONES[o]}${o === 2 || o === 3 ? 'ën' : 'en'}${t}` : t }
  if (n === 100) return 'honderd'
  return String(n)
}
export function words(s: string): string[] {
  return s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') // één = een, ë = e
    .replace(/(\d+)[.,](\d+)/g, '$1 $2').replace(/€/g, ' ')
    .replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean)
    .flatMap((w) => (/^\d+$/.test(w) ? numberWords(Number(w)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').split(' ') : [w]))
}

/** Pairs [i, j] where a[i] = b[j], in order (longest common subsequence). */
export function lcsPairs(a: string[], b: string[]): [number, number][] {
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: [number, number][] = []
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { out.push([i, j]); i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++
  }
  return out
}

/** Which words of the target were heard, in order. */
export function matchWords(target: string, heard: string): { ok: boolean[]; score: number } {
  const a = words(target), b = words(heard)
  const ok = new Array(a.length).fill(false)
  for (const [i] of lcsPairs(a, b)) ok[i] = true
  const extra = b.length - ok.filter(Boolean).length // words heard that are not in the target
  const score = a.length ? Math.max(0, Math.round((100 * ok.filter(Boolean).length) / (a.length + Math.max(0, extra) * 0.5))) : 0
  return { ok, score }
}

// ---------- recording ----------
let recorder: MediaRecorder | null = null
let mine: string | null = null // blob url of the last recording

async function startRecording(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  const chunks: Blob[] = []
  recorder = new MediaRecorder(stream)
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop())
    if (mine) URL.revokeObjectURL(mine)
    mine = URL.createObjectURL(new Blob(chunks, { type: recorder?.mimeType || 'audio/webm' }))
    recorder = null
    render()
  }
  recorder.start()
}

// ---------- recognition ----------
// One sentence: a single short listen, the best of 5 guesses. Several sentences: keep listening through the
// small pauses between them (restarting when the phone stops on its own) until the last word is heard,
// or after a few seconds of silence.
let rec: Rec | null = null
type Best = { heard: string; ok: boolean[]; score: number; acc?: (number | null)[]; detail?: string; az?: AzureWord[] }
type Listen = { finals: string; interim: string; single: Best | null; lastAt: number; startedAt: number; stopped: boolean; timer: number; azure: boolean }
let session: Listen | null = null
let scoring = false
const SILENCE_MS = 3000, NOTHING_MS = 8000, MAX_MS = 90000
const isMulti = () => (state.text.match(/[.!?…]+["'”’]?(\s|$)/g) ?? []).length > 1

function listen(): void {
  state.heard = null
  state.error = ''
  session = { finals: '', interim: '', single: null, lastAt: Date.now(), startedAt: Date.now(), stopped: false, timer: 0, azure: azureOn() }
  if (session.azure) { void listenAzure(session); return }
  startRec()
  session.timer = window.setInterval(() => {
    const s = session
    if (!s || !isMulti()) return
    const said = (s.finals + s.interim).trim(), now = Date.now()
    if ((said && now - s.lastAt > SILENCE_MS) || (!said && now - s.startedAt > NOTHING_MS) || now - s.startedAt > MAX_MS) stopListening()
  }, 400)
}

function startRec(): void {
  const R = W.SpeechRecognition || W.webkitSpeechRecognition
  const multi = isMulti()
  const r = new R() as Rec
  rec = r
  r.lang = 'nl-NL'
  r.interimResults = multi
  r.maxAlternatives = multi ? 1 : 5
  r.continuous = multi
  r.onresult = (e: any) => {
    const s = session
    if (!s) return
    s.lastAt = Date.now()
    if (!multi) {
      const alts: string[] = Array.from(e.results[0] as ArrayLike<{ transcript: string }>).map((a) => a.transcript)
      let best: Best = { heard: alts[0] ?? '', ...matchWords(state.text, alts[0] ?? '') }
      for (const h of alts.slice(1)) { const m = matchWords(state.text, h); if (m.score > best.score) best = { heard: h, ...m } }
      s.single = best
      return
    }
    let interim = ''
    for (let i = e.resultIndex ?? 0; i < e.results.length; i++) {
      const res = e.results[i]
      if (res.isFinal) s.finals += ' ' + res[0].transcript
      else interim += ' ' + res[0].transcript
    }
    s.interim = interim
    const m = matchWords(state.text, s.finals + interim)
    if (m.ok[m.ok.length - 1]) stopListening() // the last word is said: done
    else render()
  }
  r.onerror = (e: any) => {
    const s = session
    if (multi && e.error === 'no-speech' && s && (s.finals + s.interim).trim()) return // a pause between sentences
    if (multi && e.error === 'aborted') return
    state.error = e.error === 'network' ? 'Speech check needs internet.'
      : e.error === 'not-allowed' ? 'Microphone not allowed. Allow it in the browser settings.'
      : e.error === 'audio-capture' ? 'No microphone found.'
      : e.error === 'no-speech' ? 'Heard nothing. Try again, a bit closer.' : `Speech check failed (${e.error}).`
    if (s) s.stopped = true
  }
  r.onend = () => {
    if (rec === r) rec = null
    const s = session
    if (s && multi && !s.stopped) { try { startRec(); return } catch { /* fall through */ } } // the phone stopped on its own
    finish()
  }
  r.start()
}

function stopListening(): void {
  const s = session
  if (!s) return
  s.stopped = true
  if (rec) rec.stop()
  else if (!s.azure) finish() // Azure: the recorder sees 'stopped' and sends what it has
}

// Azure: record until a pause, send the recording, colour each word by how close it was.
async function listenAzure(s: Listen): Promise<void> {
  const text = state.text
  let cap: Capture
  try {
    cap = await recordUntilQuiet({ quietMs: isMulti() ? 2500 : 1300, nothingMs: NOTHING_MS, maxMs: 55000, stopped: () => s.stopped || session !== s })
  } catch {
    state.error = 'Microphone not allowed. Allow it in the browser settings.'
    if (session === s) session = null
    auto = false
    return render()
  }
  if (session !== s) return // closed or paused
  if (cap.wav) {
    if (mine) URL.revokeObjectURL(mine)
    mine = URL.createObjectURL(cap.wav) // 'Play mine' works after a check too
    scoring = true
    render()
    try {
      const r = await scorer!.score(text, cap.wav)
      if (r.status === 'Success' && r.words.length) s.single = alignAzure(text, r)
      else state.error = 'Could not make out the words. Try again, a bit closer.'
    } catch (e) {
      state.error = (e as Error).message || 'Scoring failed.'
    }
    scoring = false
  }
  if (session === s) finish()
}

function alignAzure(target: string, r: AzureResult): Best {
  const a = words(target)
  const ref = r.words.filter((w) => w.error !== 'Insertion')
  const ok: boolean[] = new Array(a.length).fill(false), acc: (number | null)[] = new Array(a.length).fill(null)
  for (const [i, j] of lcsPairs(a, ref.map((w) => words(w.word).join('')))) {
    const w = ref[j]
    if (w.error === 'Omission') continue
    acc[i] = Math.round(w.accuracy)
    ok[i] = w.accuracy >= 60
  }
  const got = acc.filter((x): x is number => x !== null)
  const score = Math.round(r.score ?? (got.reduce((n, x) => n + x, 0) / Math.max(1, a.length)))
  const pct = (x?: number) => (x === undefined ? '' : String(Math.round(x)))
  return { heard: r.heard, ok, acc, score, az: r.words, detail: r.accuracy === undefined ? '' : `Sounds ${pct(r.accuracy)} · Flow ${pct(r.fluency)} · Complete ${pct(r.completeness)}` }
}

function finish(): void {
  const s = session
  if (!s) return
  clearInterval(s.timer)
  session = null
  const said = (s.finals + s.interim).trim()
  const best: Best | null = s.single ?? (said ? { heard: said, ...matchWords(state.text, said) } : null)
  if (best) {
    state.heard = best
    onCheck(state.text, words(state.text), best.ok, best.score, best.acc ? { acc: best.acc, words: best.az ?? [] } : undefined)
  } else if (!state.error) state.error = 'Heard nothing. Try again, a bit closer.'
  if (auto && (!best || state.error)) auto = false // hands-free pauses when nothing was heard
  render()
  if (auto && best && next) {
    const go = next
    setTimeout(() => { if (auto && next === go && practiceOpen()) { closePractice(true); go.go() } }, 1500)
  }
}

// ---------- the practice sheet ----------
const state: { text: string; heard: Best | null; error: string } = { text: '', heard: null, error: '' }
let playModel: (t: string) => Promise<void> = async () => {}
let next: { label: string; go: () => void } | null = null
/** Arrows to the sentence before and after, without going back to the list. */
export type PracticeNav = { prev?: () => void; next?: () => void; pos?: string }
let pnav: PracticeNav = {}
let auto = false // hands-free: listen as soon as the text shows, go on by itself
let autoWanted = false // paused hands-free, so offer to turn it back on
let onCheck: (target: string, words: string[], ok: boolean[], score: number, azure?: { acc: (number | null)[]; words: AzureWord[] }) => void = () => {}
/** Called after every speech check, to keep score per sound. */
export function onCheckResult(cb: typeof onCheck): void { onCheck = cb }
let el: HTMLDivElement | null = null

export const practiceOpen = () => !!el && !el.hidden

export function openPractice(text: string, play: (t: string) => Promise<void>, nextStep: typeof next = null, handsFree = false, nav: PracticeNav = {}): void {
  if (session || rec || recorder) closePractice(true) // moving on from a sheet that is still listening
  playModel = play
  next = nextStep
  pnav = nav
  auto = handsFree && canCheck()
  autoWanted = handsFree && canCheck()
  state.text = text
  state.heard = null
  state.error = ''
  if (mine) { URL.revokeObjectURL(mine); mine = null }
  if (!el) {
    el = document.createElement('div')
    el.className = 'sheet practice'
    el.addEventListener('click', onClick)
    document.body.append(el)
  }
  el.hidden = false
  render()
  if (auto) setTimeout(() => { if (auto && state.text === text && !session) listen(); render() }, 350)
}

function closePractice(keepAuto = false): void {
  recorder?.stop()
  if (session) { clearInterval(session.timer); session = null }
  rec?.abort()
  rec = null
  scoring = false
  if (!keepAuto) auto = false
  if (el) el.hidden = true
}

function targetHtml(): string {
  const toks = state.text.split(/(\s+)/)
  // every word can be tapped to hear it alone
  const tap = (t: string, cls = '', title = '') => {
    const w = t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    return w ? `<span class="pw ${cls}" data-pw="${escH(w)}"${title}>${escH(t)}</span>` : escH(t)
  }
  if (!state.heard) return toks.map((t) => (words(t).length ? tap(t) : escH(t))).join('')
  let i = 0
  return toks.map((t) => {
    if (!words(t).length) return escH(t)
    const n = words(t).length, ok = state.heard!.ok.slice(i, i + n).every(Boolean)
    const acc = state.heard!.acc?.slice(i, i + n).filter((x): x is number => x !== null) ?? []
    i += n
    const cls = !ok ? 'miss' : acc.length && Math.min(...acc) < 80 ? 'near' : 'hit'
    return tap(t, cls, acc.length ? ` title="${Math.min(...acc)}%"` : '')
  }).join('')
}

function render(): void {
  if (!el) return
  const recording = !!recorder, listening = !!session, az = azureOn()
  const h = state.heard
  el.innerHTML = `<div class="sheet-in">
    <button class="close" data-p="close" aria-label="Close">✕</button>
    ${pnav.prev || pnav.next ? `<div class="pnav"><button class="btn" data-p="prev" aria-label="Previous sentence" ${pnav.prev ? '' : 'disabled'}>‹</button><span>${escH(pnav.pos ?? '')}</span><button class="btn" data-p="fwd" aria-label="Next sentence" ${pnav.next ? '' : 'disabled'}>›</button></div>` : ''}
    <p class="hint">${auto ? (listening ? 'Hands-free: listening… read it out loud' : 'Hands-free') : 'Say it out loud'}</p>
    <p class="ptarget">${targetHtml()}</p>
    ${h ? `<p class="pscore ${h.score >= 80 ? 'good' : h.score >= 50 ? 'mid' : 'low'}">${h.score}%<small>It heard: “${escH(h.heard)}”</small>${h.detail ? `<small>${escH(h.detail)}</small>` : ''}</p>` : ''}
    ${state.error ? `<p class="perr">${escH(state.error)}</p>` : ''}
    <div class="row">
      <button class="btn" data-p="model">Listen</button>
      ${canRecord() ? `<button class="btn ${recording ? 'rec' : 'primary'}" data-p="rec" ${listening ? 'disabled' : ''}>${recording ? 'Stop' : mine ? 'Record again' : 'Record me'}</button>` : ''}
    </div>
    ${mine && !recording ? `<div class="row"><button class="btn" data-p="mine">Play mine</button><button class="btn" data-p="both">Dutch, then mine</button></div>` : ''}
    ${canCheck() ? `<button class="btn ${listening ? 'rec' : ''}" data-p="check" ${recording ? 'disabled' : ''}>${scoring ? 'Scoring…' : listening ? (az ? 'Listening… stops after a pause' : 'Listening… speak now') : 'Check me (needs internet)'}</button>` : ''}
    ${next ? `<div class="row">${auto ? '<button class="btn" data-p="pause">Pause</button>' : next && canCheck() && autoWanted ? '<button class="btn" data-p="resume">Hands-free on</button>' : ''}<button class="btn primary" data-p="next">${escH(next.label)}</button></div>` : ''}
    <p class="hint small">${az ? 'Scored per word and sound: green is close to a native speaker, orange is a bit off, red is missed or wrong.' : canCheck() ? 'The check shows which words a speech recogniser understood. It does not grade your accent.' : 'Compare your recording with the Dutch voice.'}</p>
  </div>`
}

function playMine(): Promise<void> {
  return new Promise((res) => {
    if (!mine) return res()
    const a = new Audio(mine)
    a.onended = () => res()
    a.play().catch(() => res())
  })
}

async function onClick(ev: Event): Promise<void> {
  const w = (ev.target as HTMLElement).closest<HTMLElement>('[data-pw]')
  if (w) { await playModel(w.dataset.pw!); return }
  const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-p]')
  if (!b) return
  switch (b.dataset.p) {
    case 'prev': case 'fwd': {
      const go = b.dataset.p === 'prev' ? pnav.prev : pnav.next
      if (go) { closePractice(auto); go() }
      return
    }
    case 'close': return closePractice()
    case 'next': { const n = next, a = auto; closePractice(a); n?.go(); return }
    case 'pause': auto = false; autoWanted = true; if (session) { clearInterval(session.timer); session = null; rec?.abort() } return render()
    case 'resume': auto = true; if (!session) listen(); return render()
    case 'model': await playModel(state.text); return
    case 'mine': await playMine(); return
    case 'both': {
      await playModel(state.text)
      await new Promise((r) => setTimeout(r, 300))
      await playMine()
      return
    }
    case 'rec':
      if (recorder) { recorder.stop(); return }
      try { await startRecording() } catch { state.error = 'Microphone not allowed. Allow it in the browser settings.' }
      return render()
    case 'check':
      if (scoring) return
      if (session) { stopListening(); return }
      try { listen() } catch { state.error = 'Speech check is not available here.' }
      return render()
  }
}
