-- Phones that want notifications, and the timer that looks at GitHub while the app is closed.
create table public.push_devices (
  -- Expo's address for one phone. Whoever signed in on it last gets its notifications.
  token text primary key,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  created_at timestamptz not null default now(),
  -- When this user was last looked at, to take turns and never twice at once.
  checked_at timestamptz not null default 'epoch'
);
create index push_devices_user on public.push_devices (user_id);
create index push_devices_turn on public.push_devices (checked_at);

-- One row: where the timer calls, and the key that proves it is the timer. The key is made here, so it is in no file.
create table public.watch_config (
  id boolean primary key default true check (id),
  key text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  -- Filled in by the backend, which knows its own address.
  url text
);
insert into public.watch_config default values;

alter table public.push_devices enable row level security;
alter table public.watch_config enable row level security;
revoke all on public.push_devices, public.watch_config from anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Calls nothing while nobody wants notifications.
select cron.schedule('prpocket-watch', '*/2 * * * *', $$
  select net.http_post(
    url := w.url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-watch-key', w.key),
    body := '{}'::jsonb
  )
  from public.watch_config w
  where w.url is not null and exists (select 1 from public.push_devices)
$$);
select cron.schedule('prpocket-tidy', '17 3 * * *', $$
  delete from cron.job_run_details where end_time < now() - interval '3 days'
$$);
