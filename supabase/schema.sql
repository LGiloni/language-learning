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

-- Book library: books you import are kept here too, so your other devices can get them. Private: each user
-- sees only their own. The file is the book as the app reads it (text only, gzip), in storage at <user id>/<book id>.
create table if not exists public.books (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  id text not null,
  title text not null,
  author text not null default '',
  size integer not null default 0,
  added timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.books enable row level security;
drop policy if exists "own books, approved users" on public.books;
create policy "own books, approved users" on public.books for all to authenticated
  using (user_id = auth.uid() and public.is_allowed())
  with check (user_id = auth.uid() and public.is_allowed());

insert into storage.buckets (id, name, public, file_size_limit) values ('books', 'books', false, 52428800)
  on conflict (id) do update set public = false, file_size_limit = 52428800;
drop policy if exists "own book files, approved users" on storage.objects;
create policy "own book files, approved users" on storage.objects for all to authenticated
  using (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text and public.is_allowed())
  with check (bucket_id = 'books' and (storage.foldername(name))[1] = auth.uid()::text and public.is_allowed());

-- Fenna's voice for books, made on demand by the Edge Function "tts": characters used per month, so books
-- never use up the free Azure speech characters (500,000 a month, shared with the word recordings).
create table if not exists public.tts_usage (month text primary key, chars integer not null default 0);
alter table public.tts_usage enable row level security; -- no policies: only the function below touches it
create or replace function public.add_tts_chars(n integer) returns integer
language plpgsql security definer set search_path = public as $$
declare total integer;
begin
  if not public.is_allowed() or n < 0 or n > 1000 then raise exception 'not allowed'; end if;
  insert into public.tts_usage values (to_char(now(), 'YYYY-MM'), n)
    on conflict (month) do update set chars = tts_usage.chars + excluded.chars
    returning chars into total;
  return total;
end $$;
revoke execute on function public.add_tts_chars(integer) from public, anon;
grant execute on function public.add_tts_chars(integer) to authenticated;

-- Approve yourself (change the email). Later, to let someone else in, run only this line with their email.
insert into public.allowed_emails values ('your-email@example.com') on conflict do nothing;
