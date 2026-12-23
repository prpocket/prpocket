# @prpocket/github

The GitHub client PRPocket's backend uses. `GitHubRest` covers the calls we need over plain REST, with no dependencies. It sends the token only to GitHub's API and never puts it in an error message.

| File | What it does |
|---|---|
| `src/index.ts` | `GitHubRest`: pull requests, comments, checks, branches, workflows |
| `src/failures.ts` | Shortens a failing check's output |
| `src/profile.ts` | Someone's public profile, their last year, and the projects that merged their pull requests |
| `src/staged.ts` | Turns Claude's commits into one, and finds the files a merge decided on |

```bash
npm test   # offline, with a stand-in for fetch
```

Two scripts talk to the real GitHub, for maintainers with test repositories:

- `npm run login-check` signs in and only reads. See [docs/SETUP.md](../../docs/SETUP.md).
- `npm run live` needs `GITHUB_TOKEN` and the `LIVE_*` variables listed in `scripts/live-check.ts`. It starts a workflow that stops before Claude runs. Use throwaway repositories.
