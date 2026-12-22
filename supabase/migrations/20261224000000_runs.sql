-- Claude runs. Only edge functions (service role) may touch it; they filter every query by user.
create table public.runs (
  id uuid primary key,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  -- pull_requests.id. No foreign key: the cached PR row goes when the PR closes.
  pr_id uuid not null,
  request_key uuid not null,
  instruction text not null,
  -- The adapter's RunHandle. Null until the workflow was started.
  handle jsonb,
  state text not null check (state in ('queued', 'running', 'unknown', 'staged', 'confirmed', 'failed', 'discarded')),
  staged_sha text,
  reason text,
  log_url text,
  created_at timestamptz not null default now(),
  unique (user_id, request_key)
);

-- One active run per PR.
create unique index runs_one_active on public.runs (user_id, pr_id)
  where state in ('queued', 'running', 'unknown', 'staged');
create index runs_latest on public.runs (user_id, pr_id, created_at desc);

alter table public.runs enable row level security;
revoke all on public.runs from anon, authenticated;
