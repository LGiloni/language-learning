# Supabase: login, sync and pronunciation scoring (step 6)

What it gives: sign in (email link, later Google), your progress backed up and the same on phone and laptop,
only approved people can use it, and the small server that talks to Azure for pronunciation scores.
Cost: Supabase free plan. Azure scoring uses the free Speech tier (F0) you already have.

## What you do (about 20 minutes; Google sign-in is 10 more, optional)

### 1. Project
1. Go to supabase.com, sign in with a personal account (GitHub or Google), click **New project**.
   - Name: `language-learning`, Region: an EU one (Frankfurt or Ireland), Plan: Free.
   - It asks for a database password: let it generate one and keep it in your password manager (Claude does not need it).
2. When the project is ready: **Project Settings > API Keys** (or "Data API"). Copy the **Project URL**
   (`https://xxxx.supabase.co`) and the **publishable** key (or "anon public" key). Paste both in the chat:
   these two are public by design (they are in every web app that uses Supabase). Never paste the
   **secret** or **service_role** key.

### 2. Database
1. **SQL Editor > New query**. Open `supabase/schema.sql` from the project folder, copy all of it in.
2. In the last line, put **your own email** (the one you will sign in with). Click **Run**. It should say "Success".

### 3. Sign-in settings
1. **Authentication > URL Configuration**:
   - Site URL: `https://lgiloni.github.io/language-learning/`
   - Redirect URLs, add both: `https://lgiloni.github.io/language-learning/**` and `http://localhost:4173/**`
2. Email sign-in is on by default (Authentication > Sign In / Providers > Email). Nothing to do.

### 4. The pronunciation server (Edge Function)
1. **Edge Functions > Deploy a new function > Via Editor**. Name it exactly `pron`.
2. Replace the example code with all of `supabase/functions/pron/index.ts`. Click **Deploy**.
3. **Edge Functions > Secrets** (or Manage secrets), add two:
   - `AZURE_KEY` = your KEY 1 from Azure (portal > dutch-voice resource > Keys and Endpoint)
   - `AZURE_REGION` = `swedencentral`

Then tell Claude "done". Claude tests it and switches it on in the app.

### 5. Google sign-in (optional, can be later)
1. console.cloud.google.com > create a project `language-learning`.
2. **Google Auth Platform** (or APIs & Services > OAuth consent screen): app name `Language learning`, your email,
   audience External, and add yourself under **Test users**.
3. **Clients > Create client > Web application**:
   - Authorized JavaScript origins: `https://lgiloni.github.io`
   - Authorized redirect URIs: the callback URL Supabase shows on its Google provider page
     (Authentication > Sign In / Providers > Google), like `https://xxxx.supabase.co/auth/v1/callback`
4. Copy the **Client ID** and **Client secret** into that Supabase Google page, switch it on, Save.
   (Don't paste the secret in the chat.)

## Letting someone else in
SQL Editor: `insert into public.allowed_emails values ('their@email.com');` Remove: `delete from public.allowed_emails where email = 'their@email.com';`

## What Claude does
- The app: sign in, sync (merges both devices: every review counts once), approval check, Azure scoring in Speak.
- Books stay on the phone only (not synced).
