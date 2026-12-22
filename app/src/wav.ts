// Record the mic as a 16 kHz mono WAV (what Azure scoring needs), stopping by itself after a pause.

export type Capture = { wav: Blob | null; reason: 'quiet' | 'nothing' | 'max' | 'stopped' }

export async function recordUntilQuiet(o: { quietMs: number; nothingMs: number; maxMs: number; stopped: () => boolean }): Promise<Capture> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const ctx = new AudioContext()
  await ctx.resume().catch(() => {})
  const src = ctx.createMediaStreamSource(stream)
  const proc = ctx.createScriptProcessor(4096, 1, 1)
  const bufs: Float32Array[] = []
  const t0 = performance.now()
  let floor = 0, nFloor = 0, startedAt = 0, startBuf = 0, lastLoud = 0
  return new Promise((resolve) => {
    let done = false
    const end = (reason: Capture['reason']) => {
      if (done) return
      done = true
      proc.onaudioprocess = null
      proc.disconnect(); src.disconnect()
      stream.getTracks().forEach((t) => t.stop())
      const rate = ctx.sampleRate
      void ctx.close()
      const keep = bufs.slice(Math.max(0, startBuf - 4)) // a little before the first word
      resolve({ wav: startedAt ? toWav(keep, rate) : null, reason })
    }
    proc.onaudioprocess = (e) => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0))
      bufs.push(d)
      let sum = 0
      for (let i = 0; i < d.length; i++) sum += d[i] * d[i]
      const rms = Math.sqrt(sum / d.length), now = performance.now()
      if (nFloor < 3) { floor = (floor * nFloor + rms) / (nFloor + 1); nFloor++ } // the first ~0.25 s: room noise
      if (rms > Math.max(0.015, floor * 3)) { if (!startedAt) { startedAt = now; startBuf = bufs.length - 1 } lastLoud = now }
      if (o.stopped()) end('stopped')
      else if (startedAt && now - lastLoud > o.quietMs) end('quiet')
      else if (!startedAt && now - t0 > o.nothingMs) end('nothing')
      else if (now - t0 > o.maxMs) end('max')
    }
    src.connect(proc)
    proc.connect(ctx.destination) // a ScriptProcessor only runs when connected; it outputs silence
  })
}

/** Float samples at any rate -> 16 kHz 16-bit mono WAV. */
export function toWav(bufs: Float32Array[], rate: number): Blob {
  const len = bufs.reduce((n, b) => n + b.length, 0)
  const all = new Float32Array(len)
  let o = 0
  for (const b of bufs) { all.set(b, o); o += b.length }
  const ratio = rate / 16000, n = Math.floor(len / ratio)
  const pcm = new Int16Array(n)
  for (let i = 0; i < n; i++) { // average the samples that fall into each output sample
    const a = Math.floor(i * ratio), b = Math.max(a + 1, Math.floor((i + 1) * ratio))
    let s = 0
    for (let j = a; j < b && j < len; j++) s += all[j]
    const v = Math.max(-1, Math.min(1, s / (b - a)))
    pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff
  }
  const h = new DataView(new ArrayBuffer(44))
  const str = (at: number, s: string) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)))
  str(0, 'RIFF'); h.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ')
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true)
  h.setUint32(24, 16000, true); h.setUint32(28, 32000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true)
  str(36, 'data'); h.setUint32(40, n * 2, true)
  return new Blob([h.buffer, pcm.buffer], { type: 'audio/wav' })
}

/** Keep listening and hand over a WAV at each pause (reading on without stopping). A stretch longer than
 *  softMs is cut at the next short dip, and always at hardMs. Ends when stopped() or after idleMs without voice. */
export async function recordStream(o: { quietMs: number; idleMs: number; softMs: number; hardMs: number; stopped: () => boolean; onChunk: (wav: Blob) => void; onLevel?: (talking: boolean) => void }): Promise<'stopped' | 'idle'> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } })
  const ctx = new AudioContext()
  await ctx.resume().catch(() => {})
  const src = ctx.createMediaStreamSource(stream)
  const proc = ctx.createScriptProcessor(4096, 1, 1)
  const rate = ctx.sampleRate
  let bufs: Float32Array[] = [], pre: Float32Array[] = []
  let floor = 0, nFloor = 0, startedAt = 0, lastLoud = performance.now(), talking = false
  return new Promise((resolve) => {
    let done = false
    const flush = () => { if (startedAt && bufs.length) o.onChunk(toWav([...pre, ...bufs], rate)); bufs = []; pre = []; startedAt = 0 }
    const end = (why: 'stopped' | 'idle') => {
      if (done) return
      done = true
      proc.onaudioprocess = null
      proc.disconnect(); src.disconnect()
      stream.getTracks().forEach((t) => t.stop())
      void ctx.close()
      flush()
      resolve(why)
    }
    proc.onaudioprocess = (e) => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0))
      let sum = 0
      for (let i = 0; i < d.length; i++) sum += d[i] * d[i]
      const rms = Math.sqrt(sum / d.length), now = performance.now()
      if (nFloor < 3) { floor = (floor * nFloor + rms) / (nFloor + 1); nFloor++ }
      const loud = rms > Math.max(0.015, floor * 3)
      if (loud) lastLoud = now
      if (loud !== talking) { talking = loud; o.onLevel?.(loud) }
      if (startedAt) bufs.push(d)
      else { pre.push(d); if (pre.length > 4) pre.shift() } // a little before the first word
      if (loud && !startedAt) startedAt = now
      if (o.stopped()) return end('stopped')
      if (startedAt) {
        const len = now - startedAt
        if (now - lastLoud > o.quietMs || len > o.hardMs || (len > o.softMs && !loud)) flush()
      } else if (now - lastLoud > o.idleMs) end('idle')
    }
    src.connect(proc)
    proc.connect(ctx.destination)
  })
}
