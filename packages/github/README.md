# @prpocket/github

`GitHubRest` implements the `GitHubClient` interface from `packages/agents` over plain REST. It has no dependencies and sends the token only to the GitHub API.

- `npm test` runs the unit tests with a stand-in `fetch`.
- `npm run live` runs `scripts/live-check.ts` against throwaway repos. It never calls Claude. Set `GITHUB_TOKEN` and the `LIVE_*` variables listed in the script.

Not covered by the live check: `postComment` (it would post a public comment) and a successful `fastForwardBranch` (shown manually with the same API call).
