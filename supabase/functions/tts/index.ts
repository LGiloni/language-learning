// Supabase Edge Function "tts": Fenna's voice (Azure) for text that has no recording, such as book sentences.
// Signed-in, approved users only. Books may use up to BOOK_CAP characters a month of the free 500,000, the rest
// stays for the word recordings (scripts/make_audio.py). Uses the speech key secrets (AZURE_KEY, AZURE_REGION).
// Body: { text } (up to 600 characters). Returns: audio/mpeg, or { error } with 429 when the month's share is used.

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const VOICE = 'nl-NL-FennaNeural'
const BOOK_CAP = 400_000

type Env = (k: string) => string | undefined
const esc = (t: string) => t.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]!))

export async function handle(req: Request, env: Env, fetcher: typeof fetch = fetch): Promise<Response> {
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  // deno-lint-ignore no-explicit-any
  const body: any = await req.json().catch(() => ({}))
  const text = String(body.text ?? '').trim()
  if (!text || text.length > 600) return json({ error: 'Missing or too long text.' }, 400)

  // signed in and approved, and this month's share not used up: the database checks both and counts
  const apikey = env('SUPABASE_ANON_KEY') ?? env('SUPABASE_PUBLISHABLE_KEY') ?? req.headers.get('apikey') ?? ''
  const used = await fetcher(`${env('SUPABASE_URL')}/rest/v1/rpc/add_tts_chars`, {
    method: 'POST', body: JSON.stringify({ n: text.length }),
    headers: { apikey, Authorization: req.headers.get('Authorization') ?? '', 'Content-Type': 'application/json' },
  })
  if (!used.ok) return json({ error: 'Sign in with an approved account first.' }, 401)
  if ((await used.json()) > BOOK_CAP) return json({ error: "This month's voice for books is used up." }, 429)

  const region = env('AZURE_REGION') ?? 'swedencentral'
  const ssml = `<speak version='1.0' xml:lang='nl-NL'><voice name='${VOICE}'>${esc(text)}</voice></speak>`
  const r = await fetcher(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST', body: ssml,
    headers: { 'Ocp-Apim-Subscription-Key': env('AZURE_KEY') ?? '', 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'language-learning' },
  })
  if (!r.ok) return json({ error: `Azure said ${r.status}` }, r.status === 429 ? 429 : 502)
  return new Response(r.body, { headers: { ...CORS, 'Content-Type': 'audio/mpeg' } })
}

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno
if (D?.serve) D.serve((req: Request) => handle(req, (k) => D.env.get(k)))
