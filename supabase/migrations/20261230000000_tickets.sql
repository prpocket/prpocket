-- Projects that keep their tickets in a public Jira.
-- "host/PROJECT". Empty when the user said there is none, null while it is not known.
alter table public.projects add column jira text;

-- A row of issues is either a GitHub issue, with its number, or a ticket, as "host/KEY-12".
alter table public.issues
  alter column number drop not null,
  add column ticket text,
  add constraint issues_number_or_ticket check (num_nonnulls(number, ticket) = 1),
  add unique (user_id, owner, repo, ticket);
