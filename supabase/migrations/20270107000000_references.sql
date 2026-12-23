-- Pictures sent along with a task, for the AI only. A table and not a bucket, so that they can't have a public address
-- and go together with their run and their account. Deleted when the run ends, and after a day at the latest.
create table public.run_references (
  id uuid primary key,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  -- Null until a run is started with it.
  run_id uuid references public.runs (id) on delete cascade,
  -- owner/repo the run works in. Only that repository's workflow may fetch it.
  place text,
  -- One moment of a video.
  frame boolean not null default false,
  -- A JPEG as base64.
  data text not null check (length(data) <= 1400000),
  -- clock_timestamp keeps the order of pictures that arrive together.
  created_at timestamptz not null default clock_timestamp()
);
create index run_references_user on public.run_references (user_id, created_at);
create index run_references_run on public.run_references (run_id);
create index run_references_age on public.run_references (created_at);

alter table public.run_references enable row level security;
revoke all on public.run_references from anon, authenticated;

-- How many went along, which is all that stays.
alter table public.runs add column reference_count smallint not null default 0;

-- The tidying from 20270106000000_news.sql, under the same name, now also for old pictures. Every hour, so that none gets older than a day.
select cron.schedule('prpocket-tidy', '17 * * * *', $$
  delete from public.run_references where created_at < now() - interval '22 hours';
  delete from cron.job_run_details where end_time < now() - interval '3 days';
  delete from public.news where at < now() - interval '90 days' or read_at < now() - interval '30 days';
$$);
