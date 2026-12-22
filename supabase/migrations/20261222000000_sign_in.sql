-- Tables for GitHub sign-in. Only edge functions (service role) may touch them:
-- row-level security is on with no policies, and client roles have no grants.

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  github_id bigint not null unique,
  login text not null,
  created_at timestamptz not null default now()
);

create table public.github_tokens (
  user_id uuid primary key references public.profiles (user_id) on delete cascade,
  access_enc text not null,
  refresh_enc text not null,
  access_expires_at timestamptz not null,
  refresh_expires_at timestamptz not null
);

-- A sign-in that has been sent to GitHub and not yet returned.
create table public.auth_flows (
  state_hash text primary key,
  app_challenge text not null,
  github_verifier text not null,
  expires_at timestamptz not null
);

-- A one-time code handed to the app, waiting to be exchanged for a session.
create table public.app_codes (
  code_hash text primary key,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  app_challenge text not null,
  expires_at timestamptz not null
);

alter table public.profiles enable row level security;
alter table public.github_tokens enable row level security;
alter table public.auth_flows enable row level security;
alter table public.app_codes enable row level security;

revoke all on public.profiles, public.github_tokens, public.auth_flows, public.app_codes from anon, authenticated;
