-- Who the user says they are in the project's public Jira, as { "id", "name" }, so that the tickets assigned to them
-- can be found: PRPocket reads Jira without signing in. False when they have no name there, null while nobody asked.
-- It goes with the project's link to that Jira, with the project and with the account.
alter table public.projects
  add column jira_person jsonb,
  add constraint projects_person_in_jira check (jira_person is null or jira like '%/%');
