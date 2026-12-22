// Dutch audio: recorded neural voice files (audio/index.json, made by scripts/make_audio.py) when there is one
// for the text, otherwise the phone's built-in voice.
let voice: SpeechSynthesisVoice | null = null
let clips: Record<string, string> = {}
let playing: HTMLAudioElement | null = null

function pickVoice(): void {
  const vs = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : []
  voice = vs.find((v) => v.lang.replace('_', '-') === 'nl-NL') ?? vs.find((v) => v.lang.toLowerCase().startsWith('nl')) ?? null
}

/** The same cleaning as make_audio.py clean(), so texts match the index. */
export const clean = (t: string) => t.replace(/\.\.\./g, ' ').split(/\s+/).filter(Boolean).join(' ')

export async function initSpeech(): Promise<void> {
  if (typeof speechSynthesis !== 'undefined') {
    pickVoice()
    speechSynthesis.addEventListener?.('voiceschanged', pickVoice)
  }
  try {
    const r = await fetch('audio/index.json')
    if (r.ok) clips = await r.json()
  } catch {
    clips = {} // no recordings yet, or offline before the first install: use the phone voice
  }
}

// ---------- voices for offline: downloaded only when asked (Settings > Downloads for offline) ----------
// A voice that was played once is kept anyway (service worker cache 'audio').
const AUDIO_CACHE = 'audio'
const clipUrls = () => [...new Set(Object.values(clips))].map((f) => new URL(`audio/${f}`, location.href).href)
export const canKeepOffline = () => typeof caches !== 'undefined'

export async function voicesSaved(): Promise<{ have: number; total: number }> {
  const total = clipUrls().length
  if (!canKeepOffline() || !total) return { have: 0, total }
  const have = new Set((await (await caches.open(AUDIO_CACHE)).keys()).map((r) => r.url))
  return { have: clipUrls().filter((u) => have.has(u)).length, total }
}

/** Fetch the voices not saved yet, 4 at a time. Returns true when all are saved. */
export async function downloadVoices(step: (have: number, total: number) => void, stopped: () => boolean): Promise<boolean> {
  const cache = await caches.open(AUDIO_CACHE)
  const have = new Set((await cache.keys()).map((r) => r.url))
  const all = clipUrls(), todo = all.filter((u) => !have.has(u))
  let done = all.length - todo.length
  const failed: string[] = []
  step(done, all.length)
  const get = (u: string) => cache.add(u).then(() => { done++ }, () => { failed.push(u) })
  for (let i = 0; i < todo.length; i += 4) {
    if (stopped()) return false
    await Promise.all(todo.slice(i, i + 4).map(get))
    step(done, all.length)
  }
  // a file that failed (a network hiccup) gets one more try at the end
  const again = failed.splice(0)
  for (const u of again) { if (stopped()) return false; await get(u); step(done, all.length) }
  return failed.length === 0
}

export async function removeVoices(): Promise<void> {
  if (canKeepOffline()) await caches.delete(AUDIO_CACHE)
}

export const recordedCount = () => Object.keys(clips).length

export function voiceName(): string | null {
  return voice ? `${voice.name} (${voice.lang})` : null
}

/** Stops whatever is playing. */
export function stopSpeech(): void { stop() }

function stop(): void {
  playing?.pause()
  playing = null
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
}

function phoneVoice(text: string, slow: boolean, done: () => void): void {
  if (typeof speechSynthesis === 'undefined') return done()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'nl-NL'
  if (voice) u.voice = voice
  u.rate = slow ? 0.7 : 0.95
  u.onend = done
  u.onerror = done
  speechSynthesis.speak(u)
}

/** Plays the text; the promise ends when it has finished (or after a safe time, if the browser never says). */
export function speak(text: string, slow = false): Promise<void> {
  const t = clean(text)
  if (!t) return Promise.resolve()
  stop()
  return new Promise((res) => {
    let over = false
    const done = () => { if (!over) { over = true; res() } }
    setTimeout(done, (1500 + t.length * 120) * (slow ? 1.4 : 1))
    const file = clips[t] ?? clips[t.toLowerCase()] // a word at the start of a sentence: the lowercase recording
    if (!file) return phoneVoice(t, slow, done)
    const a = new Audio(`audio/${file}`)
    a.playbackRate = slow ? 0.75 : 1 // pitch is kept, so slow still sounds natural
    a.onended = done
    playing = a
    a.play().catch(() => { if (playing === a) phoneVoice(t, slow, done); else done() })
  })
}
