// Dutch text to speech with the phone's built-in voices (replaced by recorded audio in step 3).
let voice: SpeechSynthesisVoice | null = null

function pickVoice(): void {
  const vs = typeof speechSynthesis !== 'undefined' ? speechSynthesis.getVoices() : []
  voice = vs.find((v) => v.lang.replace('_', '-') === 'nl-NL') ?? vs.find((v) => v.lang.toLowerCase().startsWith('nl')) ?? null
}

export function initSpeech(): void {
  if (typeof speechSynthesis === 'undefined') return
  pickVoice()
  speechSynthesis.addEventListener?.('voiceschanged', pickVoice)
}

export function voiceName(): string | null {
  return voice ? `${voice.name} (${voice.lang})` : null
}

export function speak(text: string, slow = false): void {
  if (typeof speechSynthesis === 'undefined' || !text) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text.replace(/\.\.\./g, ''))
  u.lang = 'nl-NL'
  if (voice) u.voice = voice
  u.rate = slow ? 0.7 : 0.95
  speechSynthesis.speak(u)
}
