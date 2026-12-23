-- Which AI did a run. Null is Claude, as it was for every run before there was a choice.
alter table public.runs add column agent text check (agent in ('codex', 'gemini'));
