// Pronunciation practice: record yourself and play it back next to the Dutch voice (works offline),
// and, where the browser has speech recognition (Chrome on Android, Edge; needs internet), check which words it understood.
// The practice sheet lives outside #app, so it stays open over the study card or the reader.

type Rec = { start(): void; stop(): void; abort(): void; lang: string; interimResults: boolean; maxAlternatives: number; continuous: boolean
  onresult: ((e: any) => void) | null; onerror: ((e: any) => void) | null; onend: (() => void) | null }

const W = window as any
export const canRecord = () => !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined'
export const canCheck = () => !!(W.SpeechRecognition || W.webkitSpeechRecognition)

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

/** Which words of the target were heard, in order (longest common subsequence). */
export function matchWords(target: string, heard: string): { ok: boolean[]; score: number } {
  const a = words(target), b = words(heard)
  const L = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const ok = new Array(a.length).fill(false)
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { ok[i] = true; i++; j++ } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++
  }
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
let rec: Rec | null = null
function listen(): void {
  const R = W.SpeechRecognition || W.webkitSpeechRecognition
  rec = new R() as Rec
  rec.lang = 'nl-NL'
  rec.interimResults = false
  rec.maxAlternatives = 5
  rec.continuous = false
  state.heard = null
  state.error = ''
  rec.onresult = (e: any) => {
    const alts: string[] = Array.from(e.results[0] as ArrayLike<{ transcript: string }>).map((a) => a.transcript)
    let best = { heard: alts[0] ?? '', ...matchWords(state.text, alts[0] ?? '') }
    for (const h of alts.slice(1)) { const m = matchWords(state.text, h); if (m.score > best.score) best = { heard: h, ...m } }
    state.heard = best
    onCheck(state.text, words(state.text), best.ok, best.score)
  }
  rec.onerror = (e: any) => {
    state.error = e.error === 'network' ? 'Speech check needs internet.'
      : e.error === 'not-allowed' ? 'Microphone not allowed. Allow it in the browser settings.'
      : e.error === 'audio-capture' ? 'No microphone found.'
      : e.error === 'no-speech' ? 'Heard nothing. Try again, a bit closer.' : `Speech check failed (${e.error}).`
  }
  rec.onend = () => { rec = null; render() }
  rec.start()
}

// ---------- the practice sheet ----------
const state: { text: string; heard: { heard: string; ok: boolean[]; score: number } | null; error: string } = { text: '', heard: null, error: '' }
let playModel: (t: string) => Promise<void> = async () => {}
let next: { label: string; go: () => void } | null = null
let onCheck: (target: string, words: string[], ok: boolean[], score: number) => void = () => {}
/** Called after every speech check, to keep score per sound. */
export function onCheckResult(cb: typeof onCheck): void { onCheck = cb }
let el: HTMLDivElement | null = null

export const practiceOpen = () => !!el && !el.hidden

export function openPractice(text: string, play: (t: string) => Promise<void>, nextStep: typeof next = null): void {
  playModel = play
  next = nextStep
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
}

function closePractice(): void {
  recorder?.stop()
  rec?.abort()
  if (el) el.hidden = true
}

function targetHtml(): string {
  const toks = state.text.split(/(\s+)/)
  if (!state.heard) return escH(state.text)
  let i = 0
  return toks.map((t) => {
    if (!words(t).length) return escH(t)
    const n = words(t).length, ok = state.heard!.ok.slice(i, i + n).every(Boolean); i += n
    return `<span class="${ok ? 'hit' : 'miss'}">${escH(t)}</span>`
  }).join('')
}

function render(): void {
  if (!el) return
  const recording = !!recorder, listening = !!rec
  const h = state.heard
  el.innerHTML = `<div class="sheet-in">
    <button class="close" data-p="close" aria-label="Close">✕</button>
    <p class="hint">Say it out loud</p>
    <p class="ptarget">${targetHtml()}</p>
    ${h ? `<p class="pscore ${h.score >= 80 ? 'good' : h.score >= 50 ? 'mid' : 'low'}">${h.score}%<small>It heard: “${escH(h.heard)}”</small></p>` : ''}
    ${state.error ? `<p class="perr">${escH(state.error)}</p>` : ''}
    <div class="row">
      <button class="btn" data-p="model">Listen</button>
      ${canRecord() ? `<button class="btn ${recording ? 'rec' : 'primary'}" data-p="rec" ${listening ? 'disabled' : ''}>${recording ? 'Stop' : mine ? 'Record again' : 'Record me'}</button>` : ''}
    </div>
    ${mine && !recording ? `<div class="row"><button class="btn" data-p="mine">Play mine</button><button class="btn" data-p="both">Dutch, then mine</button></div>` : ''}
    ${canCheck() ? `<button class="btn ${listening ? 'rec' : ''}" data-p="check" ${recording ? 'disabled' : ''}>${listening ? 'Listening… speak now' : 'Check me (needs internet)'}</button>` : ''}
    ${next ? `<button class="btn primary" data-p="next">${escH(next.label)}</button>` : ''}
    <p class="hint small">${canCheck() ? 'The check shows which words a speech recogniser understood. It does not grade your accent.' : 'Compare your recording with the Dutch voice.'}</p>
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
  const b = (ev.target as HTMLElement).closest<HTMLElement>('[data-p]')
  if (!b) return
  switch (b.dataset.p) {
    case 'close': return closePractice()
    case 'next': { const n = next; closePractice(); n?.go(); return }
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
      if (rec) { rec.stop(); return }
      try { listen() } catch { state.error = 'Speech check is not available here.' }
      return render()
  }
}
