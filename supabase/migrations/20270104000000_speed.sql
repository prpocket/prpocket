-- Two things that make pages open faster.

-- A fork that was ready for Claude is taken as ready for a while, instead of asking GitHub three times on every page.
-- Only complete setups are kept. Starting a run always looks for itself.
create table public.setup_checks (
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  -- "own:owner/repo" is that repository. "for:owner/repo" is the user's copy of that project.
  place text not null,
  found jsonb not null,
  checked_at timestamptz not null,
  primary key (user_id, place)
);
alter table public.setup_checks enable row level security;
revoke all on public.setup_checks from anon, authenticated;

-- What was said before a run in the same chat, oldest first. One call, however long the chat is.
create function public.earlier_runs(of_user uuid, from_run uuid, most integer)
returns setof public.runs
language sql stable
set search_path = ''
as $$
  with recursive chat as (
    select r.id, r.follows, 0 as back
    from public.runs r
    where r.user_id = of_user and r.id = from_run
    union all
    select r.id, r.follows, c.back + 1
    from chat c
    join public.runs r on r.id = c.follows and r.user_id = of_user
    where c.back < most
  )
  select r.* from chat c join public.runs r on r.id = c.id
  where c.back > 0
  order by c.back desc
$$;
revoke all on function public.earlier_runs(uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.earlier_runs(uuid, uuid, integer) to service_role;
