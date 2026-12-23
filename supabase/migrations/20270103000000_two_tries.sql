-- 'aside' is a finished change that waits next to another try at the same task, until the user keeps one of them.
alter table public.runs drop constraint runs_state_check;
alter table public.runs add constraint runs_state_check
  check (state in ('queued', 'running', 'unknown', 'staged', 'confirmed', 'failed', 'discarded', 'answered', 'replaced', 'aside'));
