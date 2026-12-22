# PRPocket

PRPocket is a phone app (iOS and Android) that shows you which GitHub pull requests need you, and why. You can ask Claude to fix one, read the change on your phone, and push it only when you agree.

It is free forever, with no paid tier, and open source under the MIT licence.

<!-- Screenshots go here: inbox, pull request, reading Claude's change. Add the image files first, then link them. -->

> **Status: early, and looking for contributors and first users.** It isn't in the app stores yet; you run it from this repository. Sign-in and the inbox have been used on a real iPhone. Android has not been tested on a device.

## Who it's for

- **Contributors** with pull requests open in several projects, who want to answer reviews and fix failing checks away from their desk.
- **Maintainers** who want to see which pull requests are waiting for their review, and act on them.

## What it does

**Works today**

- Sign in with GitHub. Your GitHub token never reaches the phone.
- An inbox of your open pull requests in public repositories, grouped by who has to act: needs a reply, failing checks, merge conflict, a bot asking for changes, approved, waiting for approval, stale.
- Each pull request's description, reviewers, comments and checks.
- **Ask Claude**: describe the change, attach review comments, failing checks or a merge conflict, and read what Claude will be told.
- Follow the run live, read the diff, then push it to the pull request or discard it.
- Update a branch that is behind the original project.
- A guided setup for your fork.
- A "To review" tab for other people's pull requests, with approve, request changes and comment.
- Review conversations that show what is already resolved, and sending several to Claude at once.
- A checkup of what the project expects from a pull request, done with plain rules and no AI.
- Combining a pull request's commits into one, for projects that ask for that.
- Settings, including deleting your account.

**Landing now**

- Notifications when Claude finishes, a maintainer writes, a review is requested, a check fails, or there is a conflict or an approval.
- Claude's report on each change: what is done, what isn't, and whether the tests passed.
- Asking Claude a question without changing code, and replying to it to improve a change.

**Planned, not started:** turning an issue into a pull request, comparing two AI agents on one task, and app store builds. See [the plan](docs/PLAN.md).

## How Claude runs

Claude runs in **your own fork**, as a GitHub Actions workflow. Not on our servers, and not in the project you contribute to.

1. Once per fork, the app opens a pull request that adds one workflow file. You review and merge it on GitHub.
2. You save your own Claude token as a GitHub secret in that fork. PRPocket can check that the secret exists, but can't read it.
3. When you ask for a change, the workflow starts and Claude works on a separate branch, `prpocket/fix-<id>`.
4. You read the change in the app. If you confirm, it is added to your pull request as a commit in your name.

Claude and GitHub Actions usage counts against your own accounts and their limits.

## What it promises

- **It never merges a pull request.** There is no merge button and no merge endpoint.
- **Nothing reaches your pull request until you confirm it.** If the change or the branch moved after you read it, the push is refused.
- **History is only replaced when you choose one commit.** Every other push adds to the branch.
- **Your GitHub token stays on the server, encrypted.** Your Claude token stays in your fork.

[SECURITY.md](SECURITY.md) explains the limits of these protections. [docs/PRIVACY.md](docs/PRIVACY.md) lists everything that is stored.

## How it fits together

```mermaid
flowchart LR
  phone["Phone app<br/>apps/mobile"]
  api["Backend<br/>supabase/functions"]
  db[("Database<br/>supabase/migrations")]
  upstream["Original project<br/>on GitHub"]
  fork["Your fork<br/>on GitHub"]
  claude["Claude, in your fork's<br/>GitHub Actions"]

  phone -->|"session, never a GitHub token"| api
  api --> db
  api -->|"reads pull requests"| upstream
  api -->|"starts the workflow"| fork
  fork --> claude
  claude -->|"pushes a staging branch"| fork
  api -->|"moves your branch, after you confirm"| fork
  fork -->|"your pull request follows the branch"| upstream
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Try it

You need [Node.js](https://nodejs.org) 22.18 or newer (we use 26), and a phone with [Expo Go](https://expo.dev/go) or an emulator.

```bash
git clone <this repository's URL> prpocket
cd prpocket/apps/mobile
npm ci
```

Start it with made-up pull requests:

```bash
# macOS and Linux
EXPO_PUBLIC_DATA_SOURCE=sample npx expo start --clear
```

```powershell
# Windows PowerShell
$env:EXPO_PUBLIC_DATA_SOURCE = "sample"; npx expo start --clear
```

Scan the QR code with your phone. A banner says "Sample data" when it worked.

Sample mode has two limits today: the sign-in screen still comes first, and the sample pull requests can't be opened. Both are [good first issues](docs/GOOD_FIRST_ISSUES.md).

Without `EXPO_PUBLIC_DATA_SOURCE`, the app shows your real pull requests through the PRPocket backend. To run a backend of your own, follow [docs/SETUP.md](docs/SETUP.md).

## What's in this repository

| Folder | What it is |
|---|---|
| `apps/mobile/` | The app: Expo, React Native, TypeScript |
| `supabase/` | The backend: Deno edge functions and the database tables |
| `packages/github/` | The GitHub client, with no dependencies |
| `packages/agents/` | How Claude is started and followed, and the workflow added to your fork |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [API](docs/API.md), [setup](docs/SETUP.md), [privacy](docs/PRIVACY.md), [plan](docs/PLAN.md) |

## Contributing

Help is very welcome: code, testing on your own phone, design, or telling us what is confusing. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [good first issues](docs/GOOD_FIRST_ISSUES.md). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

PRPocket is an independent project. It is not made or endorsed by GitHub or Anthropic.

## Licence

[MIT](LICENSE)
