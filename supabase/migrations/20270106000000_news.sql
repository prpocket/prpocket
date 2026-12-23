-- The user's inbox: what changed on their pull requests, and which runs ended. No comment text and nothing an AI said.
create table public.news (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  -- Names the event, so that whoever finds it a second time adds nothing.
  key text not null,
  kind text not null,
  -- As runs.pr_id: a pull request, or the issue a run was about. No foreign key, because it goes when the pull request closes.
  pr_id uuid not null,
  run_id uuid references public.runs (id) on delete cascade,
  agent text,
  -- As runs.about.
  about jsonb,
  -- When it happened, as far as that is known, or else when it was found.
  at timestamptz not null,
  read_at timestamptz,
  -- The user cleared it. It stays for a while, so that it isn't found again.
  done_at timestamptz,
  unique (user_id, key)
);

create index news_list on public.news (user_id, at desc, id desc) where done_at is null;
create index news_unread on public.news (user_id) where read_at is null and done_at is null;
create index news_run on public.news (run_id);

alter table public.news enable row level security;
revoke all on public.news from anon, authenticated;

-- One page, newest first, and how many are unread in all. One call, however the user filters.
-- "open": whether the app still has a page for it. A run's news goes with the run.
create function public.news_page(of_user uuid, before_at timestamptz, before_id uuid, only_unread boolean, most integer)
returns jsonb
language sql stable
set search_path = ''
as $$
  select jsonb_build_object(
    'unread', (select count(*) from public.news n where n.user_id = of_user and n.read_at is null and n.done_at is null),
    'items', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.at desc, p.id desc)
      from (
        select n.id, n.kind, n.pr_id, n.run_id, n.agent, n.about, n.at, n.read_at is not null as read,
          n.run_id is not null or exists (select 1 from public.pull_requests r where r.id = n.pr_id and r.user_id = of_user) as open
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
revoke all on function public.news_page(uuid, timestamptz, uuid, boolean, integer) from public, anon, authenticated;
grant execute on function public.news_page(uuid, timestamptz, uuid, boolean, integer) to service_role;

-- The nightly tidying from 20261227000000_push.sql, under the same name, now also for old news.
select cron.schedule('prpocket-tidy', '17 3 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '3 days';
  delete from public.news where at < now() - interval '90 days' or read_at < now() - interval '30 days';
$$);
