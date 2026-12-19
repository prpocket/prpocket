# PRPocket: mobile PR inbox that dispatches AI agents

## Context
Open-source contributors now open PRs with AI agents, but managing them from a phone is awkward. GitHub Mobile only knows Copilot. The Claude and ChatGPT apps only drive their own sessions. Happy, Omnara and CodeAgent supervise agent sessions, not PRs. No app is built around the **PR as the unit of work**.

Goal: an open-source portfolio app (iOS + Android) that gives a contributor an inbox of their PRs and tickets, shows what needs them, and lets them dispatch Claude to fix it from the phone. This is a new repo, unrelated to `indic-rag-hallu`.

Decisions made with the user:
- Goal: portfolio / open source (MIT or Apache-2.0).
- Stack: my choice (below).
- First agent: Claude only, through the `@claude` GitHub Action.
- Differentiators: agent-work review, comment-to-checklist, etiquette guard, multi-agent comparison.

## Recommended stack
- **App:** React Native + Expo (TypeScript). One codebase for both stores, EAS Build for iOS without owning a Mac, expo-notifications for push.
- **Backend:** Supabase (Postgres, auth, edge functions, row-level security). Webhook receiver for GitHub, job queue, push sender.
- **GitHub:** a **GitHub App** (not personal tokens) with webhooks. Least-privilege permissions: PRs, issues, contents (read), checks (read), comments (write).
- **LLM for review features:** Anthropic API, **user brings their own key** (BYOK, stored encrypted server-side). Anthropic restricts subscription OAuth to its own apps, so don't depend on a user's Claude login. Verify the terms at code.claude.com/docs/en/legal-and-compliance before building.
- **Agent dispatch:** an `AgentAdapter` interface (`dispatch(prRef, instruction)`, `status(runId)`). `ClaudeAdapter` posts an `@claude ...` comment on the PR. This needs the repo to have the claude-code-action workflow installed. The app checks for it and shows setup help if missing.

## Phases
**Phase 0, foundations (week 1):** repo scaffold (Expo app, Supabase project, CI), GitHub App registered, sign-in with GitHub, license, README with architecture diagram.

**Phase 1, PR inbox (weeks 2-3):**
- List the user's open PRs across repos with a state badge: needs-reply, CI failing, merge conflict, approved, stale.
- Webhook-driven refresh and push notifications for new maintainer comments, CI failures, and conflicts.
- PR detail screen: threaded comments, diff view, CI checks.

**Phase 2, dispatch Claude + the differentiators (weeks 4-6):**
- "Fix with Claude" on a comment, a CI failure, or a conflict. The app posts the `@claude` comment, then tracks the resulting commit.
- **Comment-to-checklist:** the LLM turns a review thread into actionable items. Items are ticked off when a later commit addresses them.
- **Agent-work review:** after the agent pushes, the LLM compares the new diff against each requested change. It reports addressed, partial, or missed before the user approves.
- **Etiquette guard:** fetch CONTRIBUTING.md, the PR template and recent merged-PR commit style. Flag violations in the PR or the agent's commit (title format, missing tests, wrong base branch).
- Safety rules: the app never merges. Every dispatch and push needs a confirm tap. Keep an audit log of agent actions.

**Phase 3, tickets and multi-agent comparison (weeks 7-8):**
- GitHub Issues and Jira (OAuth 2.0) in the same inbox. "Open a PR for this ticket" dispatches the agent with the ticket as context.
- **Multi-agent comparison:** add a second adapter (Copilot via issue assignment is the most documented path; Codex only if a documented dispatch path exists by then). Run the same task through both, show the diffs side by side, and let the user keep one. This is Phase 3 because the Claude-only first version cannot compare anything.

## Key risks
- **Claude billing/terms:** subscription OAuth can't be reused. Use BYOK for the app's own LLM calls. The `@claude` Action uses the repo's own configuration.
- **Dispatch depends on the repo:** the target repo needs the claude-code-action workflow. Many upstream projects will not have it. Fallback to consider: fork-based workflow in the user's own fork.
- **Merge-conflict handling:** the docs I found don't confirm that the Action can rebase or resolve conflicts. Test this early in a spike before promising the feature.
- **Apple review:** a GitHub-linked app with AI features needs a clear privacy policy and sign-in demo account.

## Critical files (new repo `prpocket/`)
- `apps/mobile/` - Expo app (`app/(tabs)/inbox.tsx`, `app/pr/[id].tsx`)
- `supabase/functions/github-webhook/` - webhook receiver and event handling
- `supabase/functions/dispatch/` - agent dispatch and job tracking
- `supabase/functions/review/` - checklist, agent-work review, etiquette guard
- `packages/agents/` - `AgentAdapter` interface and `ClaudeAdapter`
- `supabase/migrations/` - users, installations, PRs, checklist items, audit log

## Verification
1. **Spike first (day 1-2):** on a throwaway repo, comment `@claude fix X` on a PR and confirm the Action pushes a commit. Try a merge-conflict instruction and record the result.
2. Unit tests for the adapter, webhook signature check, and checklist and etiquette parsing, using mocked GitHub payloads.
3. End-to-end on a test repo: open a PR, add a review comment, receive the push notification, tap "Fix with Claude", see the commit, see the checklist update.
4. Run on a real iOS device (EAS build / TestFlight) and an Android device.
5. Confirm the app cannot merge and that every push needs a confirm tap.
