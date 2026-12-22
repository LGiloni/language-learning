// Supabase Edge Function "translate": Dutch sentences to English through Azure Translator, for signed-in,
// approved users only. Used for the English under book sentences (the app keeps the result, so a
// chapter is translated once). The key is a function secret (TRANSLATOR_KEY, TRANSLATOR_REGION).
// Body: { texts: string[] } (up to 100 sentences, 20,000 characters). Returns: { en: string[] }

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

  const apikey = env('SUPABASE_ANON_KEY') ?? env('SUPABASE_PUBLISHABLE_KEY') ?? req.headers.get('apikey') ?? ''
  const allowed = await fetcher(`${env('SUPABASE_URL')}/rest/v1/rpc/is_allowed`, {
    method: 'POST', body: '{}',
    headers: { apikey, Authorization: req.headers.get('Authorization') ?? '', 'Content-Type': 'application/json' },
  })
  if (!allowed.ok) return json({ error: 'Sign in first.' }, 401)
  if ((await allowed.json()) !== true) return json({ error: 'Your account is not approved yet.' }, 403)

  const key = env('TRANSLATOR_KEY')
  if (!key) return json({ error: 'Translation is not set up yet (Translator key missing on the server).' }, 503)
  // deno-lint-ignore no-explicit-any
  const body: any = await req.json().catch(() => ({}))
  const texts: string[] = Array.isArray(body.texts) ? body.texts.map(String) : []
  const chars = texts.reduce((a, t) => a + t.length, 0)
  if (!texts.length || texts.length > 100 || chars > 20_000) return json({ error: 'Send 1 to 100 sentences, up to 20,000 characters.' }, 400)

  const r = await fetcher('https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=nl&to=en', {
    method: 'POST', body: JSON.stringify(texts.map((Text) => ({ Text }))),
    headers: { 'Ocp-Apim-Subscription-Key': key, 'Ocp-Apim-Subscription-Region': env('TRANSLATOR_REGION') ?? 'swedencentral', 'Content-Type': 'application/json' },
  })
  if (!r.ok) return json({ error: `Translator said ${r.status}` }, 502)
  // deno-lint-ignore no-explicit-any
  const out: any[] = await r.json()
  return json({ en: out.map((x) => x.translations?.[0]?.text ?? '') })
}

// deno-lint-ignore no-explicit-any
const D = (globalThis as any).Deno
if (D?.serve) D.serve((req: Request) => handle(req, (k) => D.env.get(k)))
