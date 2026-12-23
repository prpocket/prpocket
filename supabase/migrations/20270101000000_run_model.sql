-- How strong a model the user chose for a run. Null leaves it to Claude.
alter table public.runs add column model text check (model in ('faster', 'stronger'));
