<p align="center"><img src="docs/images/icon.png" width="112" alt=""></p>
<h1 align="center">PRPocket</h1>
<p align="center"><b>Look after your GitHub pull requests from your phone, and let the AI of your choice fix what they need.</b></p>
<p align="center">
  <a href="https://github.com/prpocket/prpocket/actions/workflows/ci.yml"><img src="https://github.com/prpocket/prpocket/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/licence-MIT-4b48c8" alt="MIT licence"></a>
  <a href="docs/GOOD_FIRST_ISSUES.md"><img src="https://img.shields.io/badge/good_first_issues-welcome-4b48c8" alt="Good first issues"></a>
</p>

![Four screens: the inbox, a pull request with its next step, asking Claude for a change, and Claude's report on it](docs/images/screens.png)

<p align="center"><sub>The pull requests shown are made up.</sub></p>

A reviewer asks for a small change while you're away from your desk. PRPocket tells you, your AI makes the change in your fork, you read it on your phone, and it reaches the pull request only when you agree.

You choose the AI: **Claude**, **Codex** or **Gemini**, with your own account. The app is free for everyone, with no paid tier, and open source under the MIT licence.

> **Status: early, and looking for contributors and first users.** It isn't in the app stores yet; you run it from this repository. It is used on a real iPhone. Android has not been tested on a device.

## Who it's for

| If you contribute | If you maintain |
|---|---|
| See which of your pull requests need you, and why | See everything open in your projects, sorted by whose turn it is |
| Get a suggested next step for each one | Read the changes and the state of the checks |
| Ask your AI to answer a review, fix a check, resolve a conflict or solve an issue | Approve, request changes, comment on lines, answer issues, set labels and assign people |
| Read the change, then push it as your own commit | Know when there are new commits since your review |
| Combine your commits into one when a project wants that | Have your AI explain a pull request and point out risks before you review it |

![Four screens for maintainers: a project's open pull requests by whose turn it is, a pull request to review, a comment on one line, and the Manage sheet](docs/images/maintainers.png)

Doing more for maintainers is a main goal. [Tell us what would help you](https://github.com/prpocket/prpocket/issues/new/choose).

## What it does

**Works today**

- Sign in with GitHub. Your GitHub token never reaches the phone.
- An inbox of your open pull requests in public repositories, grouped by who has to act: needs a reply, failing checks, merge conflict, a bot asking for changes, approved, waiting for approval, stale.
- Each pull request's description, reviewers, comments and checks.
- **A plan**: which pull request to start with, what it needs, and one button that lets your AI do it.
- **Ask your AI**: just type. The app works out whether you want an answer or a change, what the AI should see (review comments, failing checks, a merge conflict) and which model fits. You can change each of them, and read what it will be told.
- Follow the run live, read the diff, then push it to the pull request or discard it.
- Update a branch that is behind the original project.
- A guided setup for your fork.
- A "To review" tab for other people's pull requests, with approve, request changes and comment.
- Review conversations that show what is already resolved, and sending several to your AI at once.
- A checkup of what the project expects from a pull request, done with plain rules and no AI.
- Combining a pull request's commits into one, for projects that ask for that.
- Settings, including deleting your account.

**New, still being tested**

- **Merged lately**: your profile shows which of your pull requests public projects merged in the last 30 days, and turns your last 7 days into a short text you can share.
- **Not now**: put off the suggestion on My PRs until later today, tomorrow, next week or until something changes. It comes back sooner if something urgent happens.
- **Answer the reviewers after a push**: reply to the conversations a change was about, and resolve them, from one card.
- **Looks similar**: an issue's page shows issues of the same project that look like it, open or closed.
- **Release notes**: what was merged since a project's latest release, sorted and ready to paste as Markdown.
- **Two AIs on the same task**: ask a second AI for its own try, compare the two and push the one you prefer.
- **A team of AIs on one task**: one plans, you approve, one writes the code, a machine runs the project's tests, and one reviews. You read and push the result. It has not had a real run on GitHub yet.
- **Assigned to you**: issues on GitHub and tickets in a public Jira that are assigned to you, in one list. One tap starts your AI on one.
- **Start with a ticket and screenshots**: paste a link to a GitHub issue or a public Jira ticket, add up to six pictures and a screen recording, and send. Your AI works on it in your fork. The pictures are never put in the repository or its log, and are deleted when the run ends.
- **Two modes, Contributing and Maintaining**: switch in one tap, and see what waits in the other.
- **An inbox** of what happened on your pull requests and runs, to open, mark as read or clear.
- **A profile page** for you and the people you work with: the last year, streaks, and which projects merged your pull requests.
- **Choose your AI**: Claude, Codex or Gemini. Claude is the one that has done real work so far. Gemini has answered its first real question, but has not changed code on GitHub yet, and Codex has not had a real run. Neither can resolve merge conflicts, and Gemini can't edit build files such as `package.json` or `pom.xml`: it tells you the edit instead.
- Notifications when your AI finishes, a maintainer writes, a review is requested, a check fails, or there is a conflict or an approval.
- A report on each change: what is done, what isn't, and whether the tests passed.
- Asking a question without changing code, and replying to it to improve a change.
- A Projects tab: every open pull request and the newest issues of the projects you look after, with what is ready to merge, who waits for a review and for how long.
- Saved replies for the things you write in every review. They stay on your phone.
- For someone else's pull request: your AI explains what it does, where to look first and what could go wrong. It only reads, and the review stays yours.
- Finding an issue to work on: which are free to take, which already have a pull request, and which are meant for newcomers.
- **Solve an issue**: open one from a project, and your AI works on it in your fork, on the project's latest code. You read the change, push it, and open the pull request yourself. The app warns you when someone else is already on it.
- For maintainers: answer an issue, close it, and set labels on issues and pull requests.
- For maintainers: assign people, ask for reviews, close or reopen, and start a newcomer's waiting checks after seeing which build files they change.
- On your own pull requests: comment, edit the title and description, switch between draft and ready, close and reopen. Edit or delete your comments, and react to others.
- For maintainers: set the milestone and lock a conversation.
- Where a project hasn't installed PRPocket, GitHub accepts these only on its own page, and the app takes you there.
- Comment on single lines of a change, suggest a fix, and reply to or resolve review conversations.
- A tab for your AI, to ask about any of your pull requests and issues, with all your chats: what is running, what waits for you, and what came before. Search them, reply, run again, share or delete.
- Choose a faster or stronger model for each run, and ask for a second opinion on a change before you push it.
- **Two tries, one push**: let your AI solve the same task again from scratch, compare both changes side by side, and push the better one.
- **Jira tickets**: for projects that use a public Jira, see its open tickets, find a free one, and let your AI work on it. No Jira sign-in.
- The app opens at once with your last lists, even offline, and a short welcome explains how it works.
- Hidden or direction-changing characters in code and file names are shown before you push, and renamed files say so.
- Ideas for what to ask, picked from what the pull request or issue needs.
- Write the pull request's title and description in the app, with the project's template filled in, or let your AI draft them.
- Choose which notifications you get, and mute a single pull request.
- **A demo without an account**: look around with made-up data before you sign in.
- Paste a link to any public pull request or issue to open it in the app.
- A new look, with Apple's Liquid Glass on iOS 26 and a frosted version elsewhere.

**Planned, not started:** giving one task to two different AIs, and app store builds. See [the plan](docs/PLAN.md).

## How the AI runs

The AI you choose runs in **your own fork**, as a GitHub Actions workflow. Not on our servers, and not in the project you contribute to.

1. Once per fork, the app opens a pull request that adds one workflow file. You review and merge it on GitHub.
2. You save your own key for that AI as a GitHub secret in that fork (see the table below). PRPocket can check that the secret exists, but can't read it.
3. When you ask for a change, the workflow starts and the change goes to a separate branch, `prpocket/fix-<id>`.
4. You read the change in the app. If you confirm, it is added to your pull request as a commit in your name.

| | What you need | What it costs |
|---|---|---|
| **Claude** | A token from a Claude Pro or Max plan, or an Anthropic key | Counts against your plan, or paid by use |
| **Codex** | A key from OpenAI. A ChatGPT plan can't be used here | Paid by use |
| **Gemini** | A key from Google AI Studio | Free with a daily limit, or paid by use |

You can set up more than one and switch in Settings. What the AI and GitHub Actions use counts against your own accounts and their limits.

## What it promises

- **It never merges a pull request.** There is no merge button and no merge endpoint.
- **Nothing reaches your pull request until you confirm it.** If the change or the branch moved after you read it, the push is refused.
- **History is only replaced when you choose it:** to combine commits into one, or to run the checks again where only a push can. Every other push adds to the branch.
- **Your GitHub token stays on the server, encrypted.** The key for your AI stays in your fork.

[SECURITY.md](SECURITY.md) explains the limits of these protections. [docs/PRIVACY.md](docs/PRIVACY.md) lists everything that is stored.

## How it fits together

```mermaid
flowchart LR
  phone["Phone app<br/>apps/mobile"]
  api["Backend<br/>supabase/functions"]
  db[("Database<br/>supabase/migrations")]
  upstream["Original project<br/>on GitHub"]
  fork["Your fork<br/>on GitHub"]
  ai["Your AI, in your fork's<br/>GitHub Actions"]

  phone -->|"session, never a GitHub token"| api
  api --> db
  api -->|"reads pull requests"| upstream
  api -->|"starts the workflow"| fork
  fork --> ai
  ai -->|"pushes a staging branch"| fork
  api -->|"moves your branch, after you confirm"| fork
  fork -->|"your pull request follows the branch"| upstream
```

More detail: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Try it

You need [Node.js](https://nodejs.org) 22.18 or newer (we use 26), and a phone with [Expo Go](https://expo.dev/go) or an emulator.

```bash
git clone https://github.com/prpocket/prpocket.git
cd prpocket/apps/mobile
npm ci
```

Start it with the demo, which needs no account:

```bash
# macOS and Linux
EXPO_PUBLIC_DATA_SOURCE=sample npx expo start --clear
```

```powershell
# Windows PowerShell
$env:EXPO_PUBLIC_DATA_SOURCE = "sample"; npx expo start --clear
```

Scan the QR code with your phone. The demo opens with made-up pull requests that you can try everything on: ask the AI, read a change, push it. Nothing is sent to GitHub or an AI, and leaving the demo resets it.

Without `EXPO_PUBLIC_DATA_SOURCE`, the app starts with the sign-in screen, which also has a button for the demo. After signing in, it shows your real pull requests through the PRPocket backend. To run a backend of your own, follow [docs/SETUP.md](docs/SETUP.md).

## What's in this repository

| Folder | What it is |
|---|---|
| `apps/mobile/` | The app: Expo, React Native, TypeScript |
| `supabase/` | The backend: Deno edge functions and the database tables |
| `packages/github/` | The GitHub client, with no dependencies |
| `packages/agents/` | How the AIs are started and followed, and the workflow added to your fork |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [API](docs/API.md), [setup](docs/SETUP.md), [privacy](docs/PRIVACY.md), [plan](docs/PLAN.md) |

## Contributing

Help is very welcome: code, testing on your own phone, design, or telling us what is confusing. Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [good first issues](docs/GOOD_FIRST_ISSUES.md). Everyone taking part follows the [code of conduct](CODE_OF_CONDUCT.md).

PRPocket is an independent project. It is not made or endorsed by GitHub, Anthropic, OpenAI or Google.

## Licence

[MIT](LICENSE)
