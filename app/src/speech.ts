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

export const recordedCount = () => Object.keys(clips).length

export function voiceName(): string | null {
  return voice ? `${voice.name} (${voice.lang})` : null
}

function stop(): void {
  playing?.pause()
  playing = null
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
}

function phoneVoice(text: string, slow: boolean): void {
  if (typeof speechSynthesis === 'undefined') return
  const u = new SpeechSynthesisUtterance(text)
  u.lang = 'nl-NL'
  if (voice) u.voice = voice
  u.rate = slow ? 0.7 : 0.95
  speechSynthesis.speak(u)
}

export function speak(text: string, slow = false): void {
  const t = clean(text)
  if (!t) return
  stop()
  const file = clips[t]
  if (!file) return phoneVoice(t, slow)
  const a = new Audio(`audio/${file}`)
  a.playbackRate = slow ? 0.75 : 1 // pitch is kept, so slow still sounds natural
  playing = a
  a.play().catch(() => { if (playing === a) phoneVoice(t, slow) })
}
