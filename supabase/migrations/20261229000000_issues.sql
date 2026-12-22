-- Issues the user opened in the app, and the branch of theirs that solves each.
-- runs.pr_id holds the id of either a pull request or one of these.
create table public.issues (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  owner text not null,
  repo text not null,
  number integer not null,
  title text not null,
  url text not null,
  visited_at timestamptz not null default now(),
  -- Null until Claude is first asked for a change.
  branch jsonb,
  unique (user_id, owner, repo, number)
);
alter table public.issues enable row level security;
revoke all on public.issues from anon, authenticated;
