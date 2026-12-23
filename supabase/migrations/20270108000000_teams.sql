-- A small team of AI helpers on one task. Each helper's work is a normal run.
create table public.teams (
  id uuid primary key,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  -- Raised with every change. Whoever changes a team names the version they saw, so no step is ever done twice.
  version integer not null default 1,
  -- Repeating a request with the same key starts nothing.
  request_key uuid not null,
  -- As runs.pr_id: a pull request, or an issue when on_issue. No foreign key, because it goes when the pull request closes.
  work_id uuid not null,
  on_issue boolean not null,
  -- As runs.about.
  about jsonb not null,
  -- What the user asked for, and whether the output of failing checks goes along.
  task text not null,
  include_failures boolean not null default false,
  -- Which AI does what: {"planner": "claude" or null, "coder": "claude", "reviewer": "codex" or null}
  helpers jsonb not null,
  reference_count smallint not null default 0,
  step text not null check (step in ('planning', 'approving', 'coding', 'reviewing', 'done', 'stopped')),
  -- What the Planner wrote, or what the user made of it.
  plan text,
  -- Rounds of fixes used so far. The limit is in _shared/team.ts, this one is only for the case that it fails.
  rounds smallint not null default 0 check (rounds between 0 and 2),
  -- Its pieces of work in order: [{"role", "key", "because"?, "at", "launchedAt"?, "endedAt"?}]. "key" is the request_key of the run.
  tasks jsonb not null,
  -- Why it can't go on by itself: {"code", "message"}
  problem jsonb,
  -- Why it ended.
  why text,
  -- When the timer last looked, to take turns and never twice at once.
  checked_at timestamptz not null default now(),
  created_at timestamptz not null,
  updated_at timestamptz not null,
  unique (user_id, request_key)
);
-- One team at a time on one thing.
create unique index teams_one_active on public.teams (user_id, work_id) where step not in ('done', 'stopped');
create index teams_list on public.teams (user_id, updated_at desc);
create index teams_working on public.teams (checked_at) where step in ('planning', 'coding', 'reviewing') and problem is null;

alter table public.teams enable row level security;
revoke all on public.teams from anon, authenticated;

alter table public.runs
  add column team_id uuid references public.teams (id) on delete cascade,
  -- What the project's own check said about the change. Only a team's run has it.
  add column check_result jsonb;
create index runs_team on public.runs (team_id) where team_id is not null;

-- A team keeps its pictures until it ends. run_id then names the one run that may fetch them now.
alter table public.run_references add column team_id uuid references public.teams (id) on delete cascade;
create index run_references_team on public.run_references (team_id) where team_id is not null;

-- A team's news opens the team. run_id is then its newest run, for apps that don't know teams.
alter table public.news add column team_id uuid references public.teams (id) on delete cascade;
create index news_team on public.news (team_id) where team_id is not null;

-- As in 20270106000000_news.sql, now also with the team.
create or replace function public.news_page(of_user uuid, before_at timestamptz, before_id uuid, only_unread boolean, most integer)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'unread', (select count(*) from public.news n where n.user_id = of_user and n.read_at is null and n.done_at is null),
    'items', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.at desc, p.id desc)
      from (
        select n.id, n.kind, n.pr_id, n.run_id, n.team_id, n.agent, n.about, n.at, n.read_at is not null as read,
          n.run_id is not null or n.team_id is not null
            or exists (select 1 from public.pull_requests r where r.id = n.pr_id and r.user_id = of_user) as open
        from public.news n
        where n.user_id = of_user and n.done_at is null
          and (before_at is null or (n.at, n.id) < (before_at, before_id))
          and (not only_unread or n.read_at is null)
        order by n.at desc, n.id desc
        limit most
      ) p
    ), '[]'::jsonb)
  )
$$;

-- The timer from 20261227000000_push.sql, under the same name. It still calls nothing while nobody wants notifications,
-- except while a team is working.
select cron.schedule('prpocket-watch', '*/2 * * * *', $$
  select net.http_post(
    url := w.url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-watch-key', w.key),
    body := '{}'::jsonb
  )
  from public.watch_config w
  where w.url is not null and (
    exists (select 1 from public.push_devices)
    or exists (select 1 from public.teams where step in ('planning', 'coding', 'reviewing') and problem is null)
  )
$$);
