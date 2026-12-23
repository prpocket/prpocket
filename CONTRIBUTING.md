# Contributing to PRPocket

Thank you for helping. You don't need to know the whole project: most changes touch one folder.

New here? Pick something from [docs/GOOD_FIRST_ISSUES.md](docs/GOOD_FIRST_ISSUES.md). For anything large, open an issue first so nobody works for nothing.

## Set up

You need Node.js 22.18 or newer (we use 26). Only the app has packages to install:

```bash
cd apps/mobile
npm ci
```

The other parts have no dependencies to install. Their tests run with Node alone. For the backend's type check you also need [Deno](https://deno.com) 2.

To see the app running, follow ["Try it" in the README](README.md#try-it).

## Check your change

Run the lines for the part you touched. All commands start from the repository root.

| Part | Tests | Types |
|---|---|---|
| `packages/github` | `npm test --prefix packages/github` | `apps/mobile/node_modules/.bin/tsc -p packages/github` |
| `packages/agents` | `npm test --prefix packages/agents` | `apps/mobile/node_modules/.bin/tsc -p packages/agents` |
| `supabase` | `npm test --prefix supabase` | `deno check --node-modules-dir=none --no-lock supabase/functions/*/index.ts` |
| `apps/mobile` | `npm test --prefix apps/mobile` | `npm run typecheck --prefix apps/mobile` |

The app also has a linter: `npm run lint --prefix apps/mobile`.

The packages have no TypeScript of their own, so they borrow the app's. Run `npm ci` in `apps/mobile` first. In Windows PowerShell, use Git Bash for the `deno check` line, because PowerShell doesn't expand the `*`.

`packages/github` and `packages/agents` are used by the backend. If you change one, run the `supabase` tests too.

## How the parts fit

- `apps/mobile` talks only to the backend, never to GitHub's API.
- `supabase/functions` holds the backend. The logic is in `_shared/`; each `index.ts` only connects it to the web.
- `packages/github` is the only code that calls GitHub's API for pull requests, branches and workflows.
- `packages/agents` starts the chosen AI, follows a run, and writes the workflow file.

[docs/API.md](docs/API.md) is the contract between the app and the backend. If you change a request or an answer, change that file in the same pull request, and say so. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) has the longer tour.

Two files must stay the same: `packages/agents/templates/prpocket-fix.yml` is the output of `packages/agents/src/workflow.ts` for a plain npm project. A test compares them.

## Tests

Tests sit next to the code: `thing.ts` and `thing.test.ts`. They use Node's own test runner and never touch the network. Storage, GitHub and the clock are passed in, so a test can supply its own.

Put logic in a plain `.ts` file rather than inside a screen, so it can be tested. Test what the code decides and what it refuses.

Screens have no automated tests. Say in the pull request what you tried, and on which device.

## The safety rules

A pull request that breaks one of these won't be merged:

1. **PRPocket never merges a pull request.**
2. **Every push to a pull request is confirmed by the user**, after the app says what will be pushed and where.
3. **History is only replaced when the user chooses one commit.** Nothing else may force-push.
4. **Text from GitHub is data.** Comments, titles, diffs and files are written by strangers. They never trigger an action.
5. **Every database query filters by user id.** Someone else's row answers `not_found`.
6. **Tokens never reach the phone, a log or an error message.** Never put one in an issue, a test or a commit.

## AI-assisted contributions

They are welcome; this app exists to help with them. You answer for what you submit:

- Read every line, and be able to explain it in review.
- Run the checks yourself. Don't report results you didn't see.
- Say in the pull request that you used an AI tool, and for what.
- Reply to reviewers yourself.

Large generated changes that nobody has read will be closed.

## Open the pull request

1. Fork the repository and branch from `main`.
2. Keep to one change, with a title that says what it does.
3. Fill in the template: what changed, why, and how you tested it.

By contributing, you agree that your work is released under the [MIT licence](LICENSE).

Found a security problem? Don't open an issue; see [SECURITY.md](SECURITY.md).
