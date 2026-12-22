# PRPocket: mobile PR inbox that dispatches AI agents

## Context
Open-source contributors now open PRs with AI agents, but managing them from a phone is awkward. GitHub Mobile only knows Copilot. The Claude and ChatGPT apps only drive their own sessions. Happy, Omnara and CodeAgent supervise agent sessions, not PRs. No app is built around the **PR as the unit of work**.

Goal: an open-source portfolio app (iOS + Android) that gives a contributor an inbox of their PRs and tickets, shows what needs them, and lets them dispatch Claude to fix it from the phone. This is a new repo, unrelated to `indic-rag-hallu`.

Decisions made with the user:
- Goal: portfolio / open source (MIT or Apache-2.0).
- Stack: my choice (below).
- First agent: Claude only. By default PRPocket starts a workflow in the contributor's own fork; an `@claude` comment is the option for repos that already use Claude.
- Free and open source throughout, with no paid tiers.
- Differentiators: agent-work review, comment-to-checklist, etiquette guard, multi-agent comparison.

## Recommended stack
- **App:** React Native + Expo (TypeScript). One codebase for both stores, EAS Build for iOS without owning a Mac, expo-notifications for push.
- **Backend:** Supabase (Postgres, auth, edge functions, row-level security). Webhook receiver for GitHub, job queue, push sender.
- **GitHub:** a **GitHub App** (not personal tokens) with webhooks. Permissions: pull requests and issues (read and write, for comments), contents (read and write, to move the PR branch on confirm), actions (read and write, to start the workflow), checks (read), secrets (read, names only, for the setup check), workflows (read and write, only to add our workflow file through a setup PR in the fork). Request nothing else.
- **LLM for review features:** Anthropic API, **user brings their own key** (BYOK, stored encrypted server-side). Anthropic restricts subscription OAuth to its own apps, so don't depend on a user's Claude login. Verify the terms at code.claude.com/docs/en/legal-and-compliance before building.
- **Agent dispatch:** an `AgentAdapter` interface (`dispatch(task)`, `status(run)`, optional `confirm(run)`). `ClaudeWorkflowAdapter` (default) starts `prpocket-fix.yml` in the contributor's fork, so the upstream project needs no setup. Claude commits to a staging branch, and the PR moves only when the user confirms. `ClaudeCommentAdapter` posts an `@claude ...` comment where the repo already has claude-code-action; the agent then pushes straight to the PR. The app checks the setup and helps when something is missing.

## Spike results (19 Dec 2026)
Run in the private repo `prpocket-spike` and then on a real fork (`prpocket/fork-test`, forked to the owner's account). All bugs were tiny.

| Question | Result |
|---|---|
| Does an `@claude` comment lead to a pushed fix? | Yes |
| Can it resolve a merge conflict? | Yes with the comment workflow, given full history and `git merge` permission |
| Can a manually started workflow fix a PR branch that lacks the workflow file? | Yes, and the PR's checks reran |
| Does it work on a PR from a real fork? | Yes. Claude fixed a broken test, and merged the original project's latest code to resolve a conflict, using a workflow that exists only in the fork |
| Do the original project's checks run after Claude pushes to the PR? | No: they waited for approval, because the pusher was `claude[bot]` |
| Do they run if Claude pushes to a staging branch and the user then moves the PR there (fast-forward, no force)? | Yes: they ran as the user and passed, with no approval |
| Can the fork workflow resolve conflicts? | Yes, once it fetches the original project's code and may run `git merge` |

What we learned:
- A run can report success without pushing anything. Show "staged" only after the staging branch has a new commit.
- Who pushes decides whether the project's checks need approval, not who wrote the commit. Claude pushes to a staging branch, and the user's own login moves the PR.
- The checkout step needs `persist-credentials: false`. Otherwise its read-only token overrides Claude's and the push is refused.
- Claude's commits are authored by `claude[bot]` with a co-author line. Offer a setting, and respect projects that require AI use to be disclosed.
- Other bots comment on PRs too. Don't count them as a maintainer waiting.

Still unproven: a project where the user is an outside contributor (their own pushes may need approval too), branch protection rules, and bugs harder than these. A move is refused if the PR branch changed while the agent worked.

## Phases
**Phase 0, foundations (week 1):** repo scaffold (Expo app, Supabase project, CI), GitHub App registered, sign-in with GitHub, license, README with architecture diagram.

**Phase 1, PR inbox (weeks 2-3):**
- List the user's open PRs across repos with a state badge: needs-reply, CI failing, merge conflict, approved, stale.
- Refresh and push notifications for new maintainer comments, CI failures, and conflicts: **polling** for upstream projects (they don't install our app), webhooks for the user's fork. Replies are drafted in the app and posted on GitHub. See `docs/API.md`.
- PR detail screen: threaded comments, diff view, CI checks.

**Phase 2, dispatch Claude + the differentiators (weeks 4-6):**
- "Fix with Claude" on a comment, a CI failure, or a conflict. The app starts the workflow in the fork, shows the staged change, and moves the PR only when the user taps Confirm.
- **Fork setup guide:** walk the contributor through adding the workflow file, installing the Claude app on that fork only, and saving a token. `checkForkSetup` reports what is missing; it cannot see whether the Claude app is installed, so the guide must say so.
- **Comment-to-checklist:** the LLM turns a review thread into actionable items. Items are ticked off when a later commit addresses them.
- **Agent-work review:** when a staged commit arrives, the LLM compares its diff against each requested change. It reports addressed, partial, or missed before the user confirms.
- **Etiquette guard:** fetch CONTRIBUTING.md, the PR template and recent merged-PR commit style. Flag violations in the PR or the agent's commit (title format, missing tests, wrong base branch).
- Safety rules: the app never merges. Every dispatch and push needs a confirm tap. Keep an audit log of agent actions.

**Phase 3, tickets and multi-agent comparison (weeks 7-8):**
- GitHub Issues and Jira (OAuth 2.0) in the same inbox. "Open a PR for this ticket" dispatches the agent with the ticket as context.
- **Multi-agent comparison:** add a second adapter (Copilot via issue assignment is the most documented path; Codex only if a documented dispatch path exists by then). Run the same task through both, show the diffs side by side, and let the user keep one. This is Phase 3 because the Claude-only first version cannot compare anything.

## Key risks
- **Claude billing/terms:** the app can't use a Claude subscription login. Use BYOK for the app's own LLM calls. The GitHub Action does accept a subscription token, saved by the user as a secret in their own fork; PRPocket never handles it.
- **Dispatch depends on fork setup:** the workflow must be on the fork's default branch, which then differs from upstream. The setup guide must check Actions, the Claude app on the fork, and the token.
- **Untrusted text:** maintainer comments and PR code can contain instructions aimed at the agent. Show the exact instruction before dispatch, and keep the workflow's permissions and allowed commands narrow.
- **Merge-conflict handling:** works from a fork when the workflow fetches the original project's code and is allowed `git merge`. A confirm is refused when the PR branch moved meanwhile, and the user must run the agent again.
- **Apple review:** a GitHub-linked app with AI features needs a clear privacy policy and sign-in demo account.

## Critical files (new repo `prpocket/`)
- `apps/mobile/` - Expo app (`app/(tabs)/inbox.tsx`, `app/pr/[id].tsx`)
- `supabase/functions/github-webhook/` - webhook receiver and event handling
- `supabase/functions/dispatch/` - agent dispatch and job tracking
- `supabase/functions/review/` - checklist, agent-work review, etiquette guard
- `packages/agents/` - `AgentAdapter` interface, the two Claude adapters, and the `prpocket-fix.yml` template
- `packages/github/` - `GitHubRest`, the real implementation of the `GitHubClient` interface (unit-tested, plus a live check on the throwaway repos)
- `supabase/migrations/` - users, installations, PRs, checklist items, audit log

## Work lanes (for a team of agents)
The contracts below are fixed. A change to one goes in its own PR first, so the lanes below can work in parallel without colliding. Each lane owns its folders, works on its own branch, and opens its own PR.

| Lane | Owns | Needs from others |
|---|---|---|
| GitHub client | `packages/github/` | Done. Implements `GitHubClient` from `packages/agents` |
| Agent adapters | `packages/agents/` | The `GitHubClient` interface |
| Backend | `supabase/` | `AgentAdapter` and `GitHubRest` |
| Mobile app | `apps/mobile/` | An API shape agreed with Backend; mock data until then |
| Review features | `supabase/functions/review/` | Diff and thread shapes from the GitHub client |
| Tests and docs | `docs/`, CONTRIBUTING, README | Nothing; reads the others |

Contracts: `AgentAdapter`, `RunHandle`, `RunStatus` and `GitHubClient` in `packages/agents/src/index.ts`, and the `prpocket-fix.yml` template, which the adapter and its tests keep in step. The backend stores a `RunHandle` as plain data. The lanes that need an API shape (Backend, Mobile) should agree it in a short doc before either starts.

## Verification
1. **Spike:** done. Remaining unknowns are listed under Spike results.
2. Unit tests for the adapter, webhook signature check, and checklist and etiquette parsing, using mocked GitHub payloads.
3. End-to-end on a test repo: open a PR, add a review comment, receive the push notification, tap "Fix with Claude", see the commit, see the checklist update.
4. Run on a real iOS device (EAS build / TestFlight) and an Android device.
5. Confirm the app cannot merge and that every push needs a confirm tap.

## Maintainer side (added 2026-12-22)

PRPocket is for maintainers as well as contributors. Proposed: one app, one sign-in, two tabs, "My PRs" and "To review". The list, the PR detail screen and the backend are shared.

Proposed first version, not yet confirmed:
- "To review": open PRs where your review is requested, or in repos where you have installed the app.
- Badges: review requested, author replied, CI awaiting approval, conflict, stale.
- Actions, each behind a confirm tap: approve, request changes, comment, approve a waiting workflow run.
- Later: PR summary, checklist of requested changes against new commits, contribution-guide check.

Rules:
- The app still does not merge (reopen only as an explicit decision).
- Approving a workflow run executes a contributor's code: show changed workflow files first.
- PR text is untrusted input to any AI feature and must never trigger an action.

Order: PR detail screen first (both sides need it), then "To review".

## Device test (2026-12-22)

Sign-in and inbox run on an iPhone in Expo Go: 9 PRs listed, badges shown, tapping a PR opens it on GitHub.
