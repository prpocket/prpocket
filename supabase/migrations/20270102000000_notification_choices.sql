-- The kinds of news a user turned off, or on again. No row means on.
create table public.notification_choices (
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  kind text not null,
  enabled boolean not null,
  -- When it was last turned on again. What happened before that is never told.
  enabled_at timestamptz,
  primary key (user_id, kind)
);
alter table public.notification_choices enable row level security;
revoke all on public.notification_choices from anon, authenticated;

-- A muted pull request sends no news. It ends with the row, when the pull request leaves the inbox.
alter table public.pull_requests
  add column muted boolean not null default false,
  add column unmuted_at timestamptz;
