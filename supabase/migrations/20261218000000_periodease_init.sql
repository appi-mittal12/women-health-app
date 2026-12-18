-- PeriodEase schema for Supabase Postgres.
-- Apply with `supabase db push`, or paste into the Supabase SQL editor.
--
-- The Flask API connects straight to Postgres, so every table has row level security
-- switched on with NO policies and no grants for the public API roles. That means the
-- anon key shipped to browsers cannot read or write any of this through Supabase's own
-- REST API. Only the Flask server can.

create table if not exists public.facilities (
  id      bigint generated always as identity primary key,
  name    text not null,
  type    text not null,
  area    text not null,
  details text not null default ''
);

-- Reports stay anonymous on purpose: no user id is stored with them.
create table if not exists public.reports (
  id          bigint generated always as identity primary key,
  facility_id bigint not null references public.facilities(id) on delete cascade,
  reason      text not null check (reason in ('Closed', 'Unavailable', 'Unclean', 'Other')),
  note        text not null default '' check (char_length(note) <= 200),
  status      text not null default 'pending' check (status in ('pending', 'confirmed', 'dismissed')),
  created     timestamptz not null default now()
);
create index if not exists reports_facility_status_idx on public.reports (facility_id, status, id desc);

-- Partner-share links. user_id is set only when the sharer is signed in, so the links
-- can be removed when that person deletes their account. Links expire after 30 days.
create table if not exists public.shares (
  token    text primary key,
  payload  jsonb not null,
  key_hash text not null,
  user_id  uuid references auth.users(id) on delete cascade,
  created  timestamptz not null default now(),
  revoked  boolean not null default false
);
create index if not exists shares_user_idx on public.shares (user_id);

-- One encrypted backup per person. `blob` is ciphertext made on the phone with a
-- passphrase the server never sees. `version` lets two devices detect a clash.
create table if not exists public.user_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  blob    text not null check (char_length(blob) <= 400000),
  version bigint not null default 1,
  updated timestamptz not null default now()
);

alter table public.facilities enable row level security;
alter table public.reports    enable row level security;
alter table public.shares     enable row level security;
alter table public.user_data  enable row level security;

do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on public.facilities, public.reports, public.shares, public.user_data from %I', r);
    end if;
  end loop;
end $$;
