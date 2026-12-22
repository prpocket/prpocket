-- The PR inbox cache. Only edge functions (service role) may touch it, as with
-- the sign-in tables; they filter every query by user. No comment text is stored.

create table public.pull_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  owner text not null,
  repo text not null,
  number integer not null,
  title text not null,
  url text not null,
  updated_at timestamptz not null,
  -- What the badges are computed from. Null until the PR's details are read.
  facts jsonb,
  facts_updated_at timestamptz,
  checked_at timestamptz,
  unique (user_id, owner, repo, number)
);

create index pull_requests_inbox on public.pull_requests (user_id, updated_at desc, id);

create table public.inbox_syncs (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  -- The last refresh that started, to allow one a minute.
  attempted_at timestamptz not null default 'epoch',
  synced_at timestamptz
);

alter table public.pull_requests enable row level security;
alter table public.inbox_syncs enable row level security;

revoke all on public.pull_requests, public.inbox_syncs from anon, authenticated;
