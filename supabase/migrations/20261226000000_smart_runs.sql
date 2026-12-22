-- Claude's report, questions that change nothing, and follow-ups to an earlier run.
alter table public.runs
  -- What Claude said at the end of the run.
  add column note text,
  add column mode text not null default 'change' check (mode in ('change', 'ask')),
  -- The earlier run this one answers. No foreign key, so either may be deleted first.
  add column follows uuid;

-- 'answered' ends a question. 'replaced' is a finished change that a follow-up is building on.
alter table public.runs drop constraint runs_state_check;
alter table public.runs add constraint runs_state_check
  check (state in ('queued', 'running', 'unknown', 'staged', 'confirmed', 'failed', 'discarded', 'answered', 'replaced'));

-- One active change per PR, and one question next to it.
drop index public.runs_one_active;
create unique index runs_one_active on public.runs (user_id, pr_id, mode)
  where state in ('queued', 'running', 'unknown', 'staged');
