// Account and sync through Supabase: sign in by email (link or 6-digit code), optional Google.
// Only approved emails may sync or use Azure scoring (the database checks this, see supabase/schema.sql).
// supabase-js loads only when an account is used, so the app stays small and works offline without it.
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { GOOGLE_SIGN_IN, SUPABASE_KEY, SUPABASE_URL } from './config'
import type { AzureResult } from './pronounce'
import { packProgress, unpackProgress } from './logpack'
import type { Progress } from './types'

let client: SupabaseClient | null = null
let sess: Session | null = null
let approved: boolean | null = null // null: not checked yet
let listener: () => void = () => {}

export const configured = () => !!SUPABASE_URL && !!SUPABASE_KEY
export const googleOn = () => configured() && GOOGLE_SIGN_IN
export const email = () => sess?.user.email ?? null
export const signedIn = () => !!sess
export const isApproved = () => approved
/** Called when sign-in state or approval changes. */
export function onChange(cb: () => void): void { listener = cb }

const redirect = () => location.origin + location.pathname
const hasStoredSession = () => Object.keys(localStorage).some((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))

async function sb(): Promise<SupabaseClient> {
  if (client) return client
  const { createClient } = await import('@supabase/supabase-js')
  client = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } })
  client.auth.onAuthStateChange((_ev, s) => {
    const was = sess?.user.id
    sess = s
    // later, not inside this callback: supabase-js holds a lock here, and calling it again would wait forever
    if (s?.user.id !== was) { approved = null; setTimeout(() => { listener(); if (s) void checkApproved() }, 0) }
  })
  return client
}

/** At start: pick up a sign-in link (?code=...) or a saved sign-in. Returns an error to show, if any. */
export async function init(): Promise<string> {
  if (!configured()) return ''
  const q = new URLSearchParams(location.search)
  const err = q.get('error_description') ?? ''
  if (!q.has('code') && !hasStoredSession() && !err) return ''
  try {
    const c = await sb()
    const { data } = await c.auth.getSession() // also finishes a sign-in link
    sess = data.session
    if (q.has('code') || err) history.replaceState(null, '', location.pathname + location.hash) // tidy the address
    if (sess) await checkApproved()
    listener()
  } catch (e) {
    return (e as Error).message
  }
  return err
}

export async function checkApproved(): Promise<boolean | null> {
  if (!sess || !navigator.onLine) return approved
  const { data, error } = await (await sb()).rpc('is_allowed')
  if (!error) { approved = data === true; listener() }
  return approved
}

export async function sendLink(addr: string): Promise<string> {
  const { error } = await (await sb()).auth.signInWithOtp({ email: addr, options: { emailRedirectTo: redirect() } })
  return error ? error.message : ''
}

export async function verifyCode(addr: string, code: string): Promise<string> {
  const { data, error } = await (await sb()).auth.verifyOtp({ email: addr, token: code, type: 'email' })
  if (error) return error.message
  sess = data.session
  await checkApproved()
  listener()
  return ''
}

export async function signInGoogle(): Promise<string> {
  const { error } = await (await sb()).auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect() } })
  return error ? error.message : ''
}

export async function signOut(): Promise<void> {
  await (await sb()).auth.signOut().catch(() => {})
  sess = null
  approved = null
  listener()
}

/** The cloud copy of progress (null if there is none yet). */
export async function pull(): Promise<Progress | null> {
  const { data, error } = await (await sb()).from('progress').select('data').maybeSingle()
  if (error) throw new Error(error.message)
  return data?.data ? unpackProgress(data.data) : null
}

export async function push(p: Progress): Promise<void> {
  const { error } = await (await sb()).from('progress').upsert({ user_id: sess!.user.id, data: packProgress(p), updated_at: new Date().toISOString() })
  if (error) throw new Error(error.message)
}

/** Azure pronunciation scores through our server function (the key stays on the server). */
export async function score(text: string, wav: Blob): Promise<AzureResult> {
  const { data } = await (await sb()).auth.getSession() // refreshes an old token
  if (!data.session) throw new Error('Sign in again (Settings).')
  const r = await fetch(`${SUPABASE_URL}/functions/v1/pron?text=${encodeURIComponent(text)}`, {
    method: 'POST', body: wav,
    headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: SUPABASE_KEY, 'Content-Type': 'audio/wav' },
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? `Scoring failed (${r.status}).`)
  return j as AzureResult
}

// ---------- book library: your imported books, private to you (table books + storage bucket books) ----------
export interface LibBook { id: string; title: string; author: string; size: number; added: string }
/** Signed in, approved and online: the library can be used. */
export const libraryOn = () => !!sess && approved === true && navigator.onLine
const bookPath = (id: string) => `${sess!.user.id}/${id}`

export async function libraryList(): Promise<LibBook[]> {
  const { data, error } = await (await sb()).from('books').select('id,title,author,size,added').order('added', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as LibBook[]
}

export async function libraryPut(b: { id: string; title: string; author: string }, file: Blob): Promise<void> {
  const c = await sb()
  // raw bytes, not a Blob: supabase-js would send a Blob as a multipart form
  const up = await c.storage.from('books').upload(bookPath(b.id), await file.arrayBuffer(), { upsert: true, contentType: 'application/octet-stream' })
  if (up.error) throw new Error(up.error.message)
  const { error } = await c.from('books').upsert({ user_id: sess!.user.id, id: b.id, title: b.title, author: b.author, size: file.size })
  if (error) throw new Error(error.message)
}

export async function libraryGet(id: string): Promise<Blob> {
  const { data, error } = await (await sb()).storage.from('books').download(bookPath(id))
  if (error || !data) throw new Error(error?.message ?? 'not found')
  return data
}

export async function libraryDelete(id: string): Promise<void> {
  const c = await sb()
  const rm = await c.storage.from('books').remove([bookPath(id)])
  if (rm.error) throw new Error(rm.error.message)
  const { error } = await c.from('books').delete().eq('id', id)
  if (error) throw new Error(error.message)
}

/** Dutch sentences to English through our server function (Azure Translator; the key stays on the server). */
export async function translate(texts: string[]): Promise<string[]> {
  const { data } = await (await sb()).auth.getSession()
  if (!data.session) throw new Error('Sign in (Settings) to get English for books.')
  const r = await fetch(`${SUPABASE_URL}/functions/v1/translate`, {
    method: 'POST', body: JSON.stringify({ texts }),
    headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? `Translation failed (${r.status}).`)
  return j.en as string[]
}

/** Fenna's voice for a text without a recording (a book sentence), through our server function. */
export async function tts(text: string): Promise<Blob> {
  if (!libraryOn()) throw new Error('not signed in')
  const { data } = await (await sb()).auth.getSession()
  if (!data.session) throw new Error('not signed in')
  const r = await fetch(`${SUPABASE_URL}/functions/v1/tts`, {
    method: 'POST', body: JSON.stringify({ text }),
    headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
  })
  if (!r.ok) throw Object.assign(new Error(`voice ${r.status}`), { status: r.status })
  return r.blob()
}
