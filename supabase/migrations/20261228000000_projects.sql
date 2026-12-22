-- The projects a user looks after or follows.
create table public.projects (
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  owner text not null,
  repo text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, owner, repo)
);
alter table public.projects enable row level security;
revoke all on public.projects from anon, authenticated;

-- When the user last opened a pull request from a project. Such a row is on neither of
-- their lists. Null for rows that are, which every existing one is.
alter table public.pull_requests add column visited_at timestamptz;
