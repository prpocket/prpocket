-- What each run was about. The stored pull request goes when it closes, but the run stays in the user's history.
-- { kind: 'pr' | 'issue', owner, repo, number, title }. Null when it is no longer known.
alter table public.runs add column about jsonb;

update public.runs r
  set about = jsonb_build_object('kind', 'pr', 'owner', p.owner, 'repo', p.repo, 'number', p.number, 'title', p.title)
  from public.pull_requests p where p.id = r.pr_id and p.user_id = r.user_id;
update public.runs r
  set about = jsonb_build_object('kind', 'issue', 'owner', i.owner, 'repo', i.repo, 'number', i.number, 'title', i.title)
  from public.issues i where i.id = r.pr_id and i.user_id = r.user_id;

create index runs_history on public.runs (user_id, created_at desc);
