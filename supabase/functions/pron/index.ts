// Supabase Edge Function "pron": pronunciation scoring through Azure, for signed-in, approved users only.
// The app sends a 16 kHz WAV recording as the body and the text that was read as ?text=...
// The Azure key never leaves the server: it is a function secret (AZURE_KEY, AZURE_REGION).
// Returns: { status, heard, score, accuracy, fluency, completeness, words: [{ word, accuracy, error, sounds: [0-100...] }] }

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

type Env = (k: string) => string | undefined

export async function handle(req: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  // signed in and on the approved list? (the database checks the sign-in token)
  const apikey = env('SUPABASE_ANON_KEY') ?? env('SUPABASE_PUBLISHABLE_KEY') ?? req.headers.get('apikey') ?? ''
  const allowed = await fetcher(`${env('SUPABASE_URL')}/rest/v1/rpc/is_allowed`, {
    method: 'POST', body: '{}',
    headers: { apikey, Authorization: req.headers.get('Authorization') ?? '', 'Content-Type': 'application/json' },
  })
  if (!allowed.ok) return json({ error: 'Sign in first.' }, 401)
  if ((await allowed.json()) !== true) return json({ error: 'Your account is not approved yet.' }, 403)

  const text = new URL(req.url).searchParams.get('text') ?? ''
  if (!text.trim() || text.length > 600) return json({ error: 'Missing or too long text.' }, 400)
  const audio = new Uint8Array(await req.arrayBuffer())
  if (audio.length < 1000 || audio.length > 2_000_000) return json({ error: 'Recording too short or too long (up to about a minute).' }, 400)

  const cfg = { ReferenceText: text, GradingSystem: 'HundredMark', Granularity: 'Phoneme', Dimension: 'Comprehensive', EnableMiscue: true }
  let bin = ''
  for (const b of new TextEncoder().encode(JSON.stringify(cfg))) bin += String.fromCharCode(b) // base64 of UTF-8 (é, ë)
  const region = env('AZURE_REGION') ?? 'swedencentral'
  const r = await fetcher(`https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=nl-NL&format=detailed`, {
    method: 'POST', body: audio,
    headers: {
      'Ocp-Apim-Subscription-Key': env('AZURE_KEY') ?? '', 'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
      'Pronunciation-Assessment': btoa(bin), Accept: 'application/json',
    },
  })
  if (!r.ok) return json({ error: `Azure said ${r.status}` }, 502)
  // deno-lint-ignore no-explicit-any
  const a: any = await r.json()
  if (a.RecognitionStatus !== 'Success') return json({ status: a.RecognitionStatus ?? 'Failed', heard: '', words: [] })
  const nb = a.NBest?.[0] ?? {}
  return json({
    status: 'Success', heard: a.DisplayText ?? '', score: nb.PronScore, accuracy: nb.AccuracyScore, fluency: nb.FluencyScore, completeness: nb.CompletenessScore,
    // deno-lint-ignore no-explicit-any
    words: (nb.Words ?? []).map((w: any) => ({
      word: w.Word, accuracy: w.AccuracyScore ?? 0, error: w.ErrorType ?? 'None',
      // deno-lint-ignore no-explicit-any
      sounds: (w.Phonemes ?? []).map((p: any) => p.AccuracyScore ?? 0),
    })),
  })
}

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno
if (D?.serve) D.serve((req: Request) => handle(req, (k) => D.env.get(k)))
