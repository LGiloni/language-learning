-- Language learning app: database setup. Paste all of this into Supabase > SQL Editor > New query, then Run.
-- Before running: put your own email in the last line (the one you will sign in with).

-- Who may use the app: an email in this list. Nobody can read or change it from the app.
create table if not exists public.allowed_emails (email text primary key);
alter table public.allowed_emails enable row level security;

-- true when the signed-in user's email is in the list
create or replace function public.is_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.allowed_emails where lower(email) = lower(auth.jwt() ->> 'email'))
$$;
grant execute on function public.is_allowed() to authenticated;

-- Each user's progress: one row, the same JSON the app keeps on the phone.
create table if not exists public.progress (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.progress enable row level security;
drop policy if exists "own progress, approved users" on public.progress;
create policy "own progress, approved users" on public.progress for all to authenticated
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

-- Approve yourself (change the email). Later, to let someone else in, run only this line with their email.
insert into public.allowed_emails values ('your-email@example.com') on conflict do nothing;
