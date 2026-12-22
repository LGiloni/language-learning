// Cloud login and sync (Supabase). Both values are public by design: the database rules decide who may read what.
// Empty = no account features (the app works on this device only).
export const SUPABASE_URL = 'https://lhgfcxvcrpkkvlccdirm.supabase.co'
export const SUPABASE_KEY = 'sb_publishable_N7rVNZNeyEIhPeFe251LUg_wQfQLTGu' // the publishable (anon) key, never the secret one
export const GOOGLE_SIGN_IN = false // true once Google is set up in Supabase (docs/SUPABASE_SETUP.md)
