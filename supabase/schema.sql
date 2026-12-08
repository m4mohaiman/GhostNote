-- GhostNote: Supabase schema
-- Run this in the Supabase SQL Editor (or via `supabase db push`).

create extension if not exists "pgcrypto";

create table if not exists public.notes (
  id                  uuid primary key default gen_random_uuid(),
  short_id            text unique not null,           -- nanoid used in URLs (/r/abc123)
  encrypted_content   text        not null,           -- base64 AES-GCM ciphertext
  encryption_key_hash text,                           -- SHA-256 of the key (integrity check only; the key itself NEVER touches the server)
  expires_at          timestamptz not null,           -- hard TTL
  is_viewed           boolean     not null default false, -- burn-after-read flag
  created_at          timestamptz not null default now()
);

create index if not exists notes_short_id_idx on public.notes (short_id);

-- Security: lock the table down completely. Route handlers use the
-- service-role key and bypass RLS; no anon/authenticated access at all.
alter table public.notes enable row level security;

revoke all on public.notes from anon, authenticated;

-- Optional: automatic cleanup of expired notes (requires pg_cron):
-- select cron.schedule('purge-expired-notes', '*/10 * * * *',
--   $$ delete from public.notes where expires_at < now() $$);
