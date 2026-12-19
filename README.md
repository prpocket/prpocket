# PRPocket

A free, open-source mobile app (iOS + Android) that gives open-source contributors one inbox for their pull requests and tickets, shows what needs them, and lets them dispatch an AI agent (Claude first) to fix it from the phone.

> Status: early scaffold. Nothing here works end to end yet.

## Why

Existing apps watch an agent *session*. PRPocket is built around the *pull request*:

- **Comment-to-checklist**: turn a long maintainer review thread into tickable items.
- **Agent-work review**: after the agent pushes, check each requested change was addressed, partly addressed, or missed.
- **Etiquette guard**: check the PR against the repo's CONTRIBUTING.md, PR template and commit style.
- **Multi-agent comparison** (later): send one task to two agents and keep the better diff.

The app never merges for you. Every dispatch and push needs a confirm tap.

## Layout

```
apps/mobile/        Expo (React Native, TypeScript) app
packages/agents/    AgentAdapter interface, Claude adapters, and the workflow template for your fork
packages/github/    GitHubRest: the real GitHub client the adapters use
supabase/           Edge functions and migrations (not created yet)
docs/PLAN.md        The build plan
```

## Contributing

This project is MIT-licensed and free forever. Contributors are very welcome; see `CONTRIBUTING.md`.

## Licence

MIT
