-- Pull requests by other people that the user reviews, next to their own.
-- Every existing row is the user's own.
alter table public.pull_requests
  add column role text not null default 'author' check (role in ('author', 'reviewer')),
  -- Who opened it. Null on rows from before this column.
  add column author text;

create index pull_requests_inbox_by_role on public.pull_requests (user_id, role, updated_at desc, id);

-- When the reviewer list was last read. Null makes the first visit read it.
alter table public.inbox_syncs add column reviews_synced_at timestamptz;
