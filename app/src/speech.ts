// Dutch audio: recorded neural voice files (audio/index.json, made by scripts/make_audio.py) when there is one
// for the text; else (book sentences) the same voice made on demand by the server (signed in, online), kept
// in the cache 'tts'; else the phone's built-in voice.
let voice: SpeechSynthesisVoice | null = null
let clips: Record<string, string> = {}
let playing: HTMLAudioElement | null = null
let token = 0 // changes on every stop: a voice still being fetched for an older call is not played

// ---------- the voice made on demand (books) ----------
type Remote = (text: string) => Promise<Blob>
let remote: Remote | null = null
let remoteOff = false // this month's share used up: the phone voice until the app restarts
const inflight = new Map<string, Promise<Blob | null>>()
/** How to get a voice for text without a recording (cloud.tts); null: none. */
export function setRemoteVoice(fn: Remote | null): void { remote = fn }
async function ttsKey(t: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`nl-NL-FennaNeural|${t}`)))
  return new URL(`tts/${[...h.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')}.mp3`, location.href).href
}
function remoteClip(t: string): Promise<Blob | null> {
  if (typeof caches === 'undefined' || typeof crypto?.subtle === 'undefined') return Promise.resolve(null)
  const was = inflight.get(t)
  if (was) return was
  const p = (async () => {
    const key = await ttsKey(t)
    const c = await caches.open('tts')
    const hit = await c.match(key)
    if (hit) return hit.blob()
    if (!remote || remoteOff || !navigator.onLine) return null
    try {
      const b = await remote(t)
      await c.put(key, new Response(b, { headers: { 'Content-Type': 'audio/mpeg' } })).catch(() => {}) // no room to keep it: still play it
      return b
    } catch (e) {
      if ((e as Error & { status?: number }).status === 429) remoteOff = true
      return null
    }
  })().finally(() => inflight.delete(t))
  inflight.set(t, p)
  return p
}
/** Get the voice for a sentence ready (the next one in the player), so it plays without a wait. */
export function prepare(text: string): void {
  const t = clean(text)
  if (t && !clips[t] && !clips[t.toLowerCase()] && remote) void remoteClip(t)
}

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
const toUrl = (f: string) => new URL(`audio/${f}`, location.href).href
const clipUrls = () => [...new Set(Object.values(clips))].map(toUrl)
export const canKeepOffline = () => typeof caches !== 'undefined'
/** Every voice file, and the voice files of some texts (texts with no recording are left out): for download packs. */
export const allVoiceUrls = clipUrls
export const voiceUrls = (texts: string[]) => [...new Set(texts.map((t) => clips[clean(t)]).filter(Boolean))].map(toUrl)
/** The voice files saved on this device. */
export async function savedVoiceUrls(): Promise<Set<string>> {
  if (!canKeepOffline()) return new Set()
  return new Set((await (await caches.open(AUDIO_CACHE)).keys()).map((r) => r.url))
}

/** Fetch the voices not saved yet, 4 at a time. Returns true when all are saved. */
export async function downloadVoices(step: (have: number, total: number) => void, stopped: () => boolean, all = clipUrls()): Promise<boolean> {
  const cache = await caches.open(AUDIO_CACHE)
  const have = new Set((await cache.keys()).map((r) => r.url))
  const todo = all.filter((u) => !have.has(u))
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

/** Remove saved voices: these files, or with none given all of them (book voices too). */
export async function removeVoices(urls?: string[]): Promise<void> {
  if (!canKeepOffline()) return
  if (!urls) { await caches.delete(AUDIO_CACHE); await caches.delete('tts'); return }
  const cache = await caches.open(AUDIO_CACHE)
  await Promise.all(urls.map((u) => cache.delete(u)))
}

export const recordedCount = () => Object.keys(clips).length

export function voiceName(): string | null {
  return voice ? `${voice.name} (${voice.lang})` : null
}

/** Stops whatever is playing. */
export function stopSpeech(): void { stop() }

function stop(): void {
  token++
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
  const mine = token
  return new Promise((res) => {
    let over = false
    const done = () => { if (!over) { over = true; res() } }
    const guard = () => setTimeout(done, (1500 + t.length * 120) * (slow ? 1.4 : 1)) // if the browser never says it ended
    const play = (src: string, after?: () => void) => {
      const a = new Audio(src)
      a.playbackRate = slow ? 0.75 : 1 // pitch is kept, so slow still sounds natural
      a.onended = () => { after?.(); done() }
      playing = a
      guard()
      a.play().catch(() => { after?.(); if (playing === a) phoneVoice(t, slow, done); else done() })
    }
    const file = clips[t] ?? clips[t.toLowerCase()] // a word at the start of a sentence: the lowercase recording
    if (file) return play(`audio/${file}`)
    if (!remote) { guard(); return phoneVoice(t, slow, done) }
    void remoteClip(t).then((b) => {
      if (mine !== token) return done() // stopped meanwhile
      if (!b) { guard(); return phoneVoice(t, slow, done) }
      const url = URL.createObjectURL(b)
      play(url, () => URL.revokeObjectURL(url))
    })
  })
}
