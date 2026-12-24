# Architecture

A tour for someone about to change the code. The exact requests and answers are in [API.md](API.md).

## The parts

| Part | Job | Start reading at |
|---|---|---|
| App, `apps/mobile` | Screens. Talks only to the backend | `src/app/` (one file per screen), `src/inbox/types.ts` |
| Backend, `supabase/functions` | Signs users in, reads GitHub, starts and follows runs, pushes on confirm | `prs/index.ts`, `runs/index.ts`, then `_shared/` |
| Database, `supabase/migrations` | Accounts, encrypted tokens, the inbox, runs | The `.sql` files, oldest first |
| GitHub client, `packages/github` | One class, `GitHubRest`, over GitHub's REST API | `src/index.ts` |
| Agents, `packages/agents` | Starts the chosen AI, reads a run's state, checks a fork's setup, writes the workflow | `src/index.ts`, `src/agents.ts`, `src/workflow.ts`, `src/setup.ts` |

The backend imports the two packages by file path. The app shares no code with them; `apps/mobile/src/inbox/types.ts` repeats the shapes from API.md.

## Two kinds of repository

This explains most of the design. The **original project** doesn't have PRPocket installed, so we can only read what is public. **Your fork** does, so there we can start a workflow and push. Your pull request follows a branch in your fork, so a push there updates the pull request, and the original project needs no setup.

## Signing in

The phone never holds a GitHub token.

1. The app makes a secret and opens `auth-start` in a browser with the secret's hash.
2. The user approves on GitHub. `auth-callback` stores the GitHub tokens, encrypted, and sends the app a one-time code.
3. The app sends the code and the secret to `auth-exchange`, and gets a normal Supabase session.

See `_shared/auth.ts` (backend) and `src/auth/` (app).

## The inbox

A refresh searches GitHub for the user's open public pull requests and reads the ones that changed. It works out facts ("has a conflict", "a person is waiting"), stores those, and turns them into badges in `_shared/badges.ts`. Comments are not stored; opening a pull request reads it live.

A refresh happens when the app asks, at most once a minute. While notifications are on, a timer also looks for news.

What is new is also written down for the Inbox tab (`_shared/news.ts`), just before the new facts are saved. `newBadges` in `push.ts` decides for both what counts as new. The table holds which pull request or run it is about and what kind of news it is; the words are made when the list is read. Storing an event a second time does nothing, because its key names the reading it was compared with.

## What the app remembers

A page shows at once from what the app already knows, and is brought up to date behind that (`apps/mobile/src/inbox/`).

- **While the app is open:** `known.ts` holds the last pages, and what a list said about pages that haven't loaded. A page read less than 20 seconds ago isn't read again, unless the app changed something since (`noteWrite` in `remember.ts`). Every answer about a run passes `source.ts`, which tells `known.sawRun`; the lists then show the run's new state before they are read again (`lately.ts`). What was closed or deleted leaves the lists at once (`gone.ts`).
- **Between starts:** the first rows of My PRs, To review and the Inbox, the added projects and the issues the user started on, their GitHub name, and their own public profile. Expo Go has no file storage among this app's packages, so `saved.ts` cuts them into pieces that fit secure storage. Never a run, a comment, code or a token. Signing out clears it.
- **The session:** the app opens with the saved one, even when it has expired. supabase-js alone would first try to renew it, and offline that ends in the sign-in page after 25 seconds.

A link or a ticket's key that is pasted into the box of the AI's tab is opened the same way (`pointed.ts`), and the box is then about that.

A pull request or issue opened from a project has no id yet. Its page opens with a stand-in (`pendingId`) and asks for the real one itself.

## Two modes

One app serves people who contribute and people who look after projects, and many do both. `modes.ts` says what each mode is about, and `mode.ts` keeps the choice on the phone. The mode decides which list the first tab shows, which part of a project opens first, and what the AI tab starts with. It never hides anything for good: the switch counts what waits in the other mode, and pages such as a pull request open the same in both.

The first tab is one tab, `(tabs)/(mine)`, whose list changes with the mode. Two tabs that take turns would be simpler to read, but Apple's tab bar (`expo-router/native-tabs`) draws every tab anew when the set of tabs changes, which loses the place in all of them, and it sends a link to a hidden tab elsewhere. `/review` still opens the list to review from the other mode, with a way back.

## Projects

The Projects tab shows everything open in a project, whoever opened it. One GraphQL query per page reads it live (`packages/github/src/board.ts`), and the same file decides whose turn each pull request is. Don't add `reviewDecision` to that query: on busy projects GitHub then gives up after ten seconds.

What a maintainer changes there goes through `_shared/triage.ts` (labels, answers) and `_shared/manage.ts` (assigning, asking for reviews, closing, reopening, checks that wait for approval). What a person writes there themselves goes through `_shared/edit.ts` (title, description, draft, comments, reactions, and also locking and milestones). All of them read the user's role from GitHub first, and `refusal` turns GitHub's answer into words. The app keeps it all in one sheet, `ManageSheet.tsx`.

## Profiles

The user's own page and anyone else's are the same thing (`_shared/profile.ts`, `packages/github/src/profile.ts`, `src/profile/` in the app). It is read from GitHub each time and stored nowhere on the server. Four requests go out at once, and all but the one for the person can fail without taking the page with them. Private repositories and the numbers of private work are taken out, for the user themselves too. The one exception is the squares of the graph: GitHub counts private work into a day without saying so, and the page tells the reader.

## Issues

An issue has no pull request yet, so PRPocket makes a branch in the user's fork (`issue-12-dark-mode`) at the project's latest commit (`_shared/issues.ts`). GitHub lets a fork's branch start there without syncing the fork. From then on a run works as below, with that branch in place of the pull request's. The user opens the pull request on GitHub, because PRPocket isn't installed on the project.

While nothing was pushed to the branch, the next change starts from the project's newest code. A branch that was already in the fork is never reused, and one that holds pushed work is never deleted.

### Tickets in Jira

For projects that use a public Jira, a ticket takes the place of an issue. `_shared/jira.ts` is the only file that talks to Jira: it reads without signing in, builds every address itself, and turns Jira's markup into Markdown. `_shared/tickets.ts` finds a project's Jira and gives a ticket the shape of an issue, so runs, setup and the issue page work for both. A ticket is a row of `issues` with `ticket` instead of `number`. `storedIssue` refuses those, so nothing meant for GitHub's issues ever runs on a ticket; use `storedWork` where either will do.

### Assigned to you

`_shared/assigned.ts` puts together what is assigned to the user: one search on GitHub, and one in each public Jira of their projects. A source that fails is named in the answer and never hides the others. Jira can't tell who is asking, so the user picks their name once, and it is kept with the project (`projects.jira_person`). In the app, `useAssigned.ts` reads it for the card in the Projects tab and for the sheet that starts from a ticket or issue.

It makes no news for the inbox. Nothing looks at it in the background, so it could only be noticed at the moment the user sees the list anyway.

## A run

```mermaid
sequenceDiagram
  participant You as You, in the app
  participant API as Backend
  participant Fork as Your fork
  participant AI as Your AI in Actions

  You->>API: Instruction
  API->>API: Check the fork's setup, store the run
  API->>Fork: Start prpocket-fix.yml
  Fork->>AI: Work on the change
  AI->>Fork: The change, on a new branch prpocket/fix-ID
  You->>API: How is it going? (every few seconds)
  API->>Fork: Read the run and the branch
  API-->>You: The change to read
  You->>API: Confirm this exact commit
  API->>Fork: Check nothing moved, commit as you, move your branch
```

Details that matter:

- **A run counts as ready only when a new commit exists on the staging branch.** A workflow can succeed without pushing anything.
- **The commit is made by the user, not by the AI.** The user reviewed it. It also means the original project's checks run as they do for any push by the user; pushes by a bot wait for approval.
- **A confirm names the commit that was read.** If the staging branch or the pull request moved, it is refused.
- **After a merge, only the files that needed a decision are shown** (`packages/github/src/staged.ts`). If that can't be told for certain, every file is.
- **History is replaced only when the user chooses it:** to combine commits (`_shared/one-commit.ts`), or to run checks again where GitHub doesn't let the user restart them (`_shared/rerun.ts`). Both name the commit they expect to replace.
- **A failed check isn't always the code.** `packages/github/src/failures.ts` reads the log for a refused download, a lost connection or a machine that stopped, and says so only when nothing in the log points at the code. Many projects don't show their logs to PRPocket. Then the app says that instead of guessing.
- **A run remembers what it was about.** The stored pull request is deleted when it closes, but its runs stay in the user's history (`_shared/history.ts`) until the user deletes them.
- **The user's choice of model is a fixed word, not a model name.** The workflow turns it into one, and the backend only sends it to a copy that knows it (`version` in `setup.ts`).
- **Pictures go around GitHub, not through it.** An input, an artifact or a commit would be public in a public fork. So the backend keeps them in a table (`_shared/references.ts`), and the job fetches them with a token that only GitHub can sign (`_shared/references-token.ts`). The step also stops the change if a picture ended up in it. [API.md](API.md#pictures-and-videos) has the steps.
- **A second opinion is a question about the staged change.** It starts from the staging branch and can't edit. The run page shows it under the change.
- **After a push, the run page offers to answer the reviewers.** `answers.ts` finds the conversations by the exact text that the instruction quotes, and leaves out any it can't tell apart, any that is resolved, and any the user answered since. It sends one reply after the other through the usual two routes, never the same one twice, and leaves a refused one in the card. The commit is named only when the push was made on that page: the pushed commit is a new one, so the run's own `stagedSha` would be wrong.
- **Dependencies are not cached.** For Claude they install while it reads, so nobody waits for them, but restoring a cache would delay its start. For Codex and Gemini they install first.
- **A staging branch is deleted once its change is pushed or discarded.** Those of failed or abandoned runs stay.
- **Notifications come from looking, not from webhooks.** A timer in the database calls `watch`, which moves the teams on and compares each pull request with what was stored (`_shared/watch.ts`, `_shared/push.ts`). What the user turned off or muted (`_shared/notify.ts`) is still read and stored, only not told, so turning it on again brings no flood.

### A team

A team is a row in `teams` and up to seven ordinary runs, which `team_id` ties to it. [API.md](API.md#teams) says what each helper does.

- **One function decides what comes next** (`next` in `_shared/team.ts`), from the team's state and how its current run ended. It knows no storage and no GitHub, so every path is tested.
- **One function does it** (`advance` in `_shared/team-work.ts`), for the app, the timer and a second phone alike. Every change of a team names the version it was made from, so of several at once only one counts. The request key of the next run is stored before the run starts, so a start that was cut short is repeated with the same key and can't start a second AI.
- **The Tester is a machine.** The workflow's `check` job runs the project's own command on the finished staging branch, and on the code before the change if it failed. It passes on the result as a message on the run, like an AI's closing message. It runs for teams only. In a normal run the AI already runs the check itself, and doing it again on a second machine would double the waiting and the minutes for every small change.
- **What one AI wrote is material for the next.** The plan, the report, the points of a review and the output of the check are cut, cleaned and quoted line by line, and the instruction says that they change no rule. What they can cause is limited to one word: ready or not.

### Three agents, one workflow file

The file has a job for each way of working:

| Job | For | What it may do |
|---|---|---|
| `fix` | Claude | Commits and pushes the staging branch itself, with the run's own token. Can merge, so it can resolve conflicts |
| `work` | Codex, Gemini | Edits files with a token that can only read. The edits leave as a patch |
| `save` | After `work` | Applies the patch to a clean copy and pushes the staging branch. No AI, no key and none of the project's code |
| `read` | All three | Reads someone else's pull request. Can write nowhere |
| `check` | After a team's change | Runs the project's check on the staging branch. No AI, no key, and a token that can only read |

Everything after that is the same for all: the backend looks for a new commit on the staging branch, whoever made it. To add an agent, see [packages/agents/README.md](../packages/agents/README.md).

### Reading someone else's pull request

A maintainer or reviewer can ask the AI to explain a pull request. That is a separate job, `read`, in the same workflow, because its code and text come from a stranger. It runs in the user's own repository or fork (`_shared/home.ts`), fetches the pull request as plain files, and lets the AI only read those. It has no staging branch and nothing to confirm. [SECURITY.md](../SECURITY.md) lists the safeguards.

`packages/agents` also has a second way to start Claude, by posting an `@claude` comment. The backend doesn't use it.

## Making it testable

Logic takes its storage, GitHub client and clock as arguments. The `*-store.ts` files and `server.ts` hold everything that needs Supabase or Deno, so the rest runs in plain Node with no network. The app follows the same idea: `logic.ts` has the decisions, and the screens draw them.

## In API.md but not built yet

Webhooks and storing an Anthropic key (`/me/anthropic-key`).
