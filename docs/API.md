# Backend and app API (v1 draft)

The contract between `apps/mobile` and `supabase/`. Change it in its own PR before changing code on either side.

## 1. Two kinds of repository

This shapes everything below.

| | Upstream project (e.g. one you contribute to) | Your fork |
|---|---|---|
| PRPocket app installed | No, and we don't ask for it | Yes |
| How we learn of changes | Polling | Webhooks |
| Reading | Public data only (to be tested, see §8) | Yes |
| Writing (comments, pushes) | Not possible | Yes |

So in v1:
- Maintainer comments, checks and conflicts are found by **polling**.
- Replies in review conversations are posted from the app where the project has the PRPocket app installed. Elsewhere GitHub refuses, and the app keeps the text and opens the page on GitHub.
- The AI's work, and Confirm, happen entirely in the fork. Confirm updates the upstream PR because the PR follows the fork branch.
- Private upstream projects are not supported.

GitHub's notifications API accepts only classic personal tokens, so we don't use it.

Posting replies to every project from inside the app would need a second sign-in (an OAuth app with `public_repo`), which grants write access to all the user's public repos. It is not in v1.

## 2. Sign-in and secrets

- The user signs in with the GitHub App's web flow (with PKCE). The backend exchanges the code:
  1. The app makes a random `verifier` and opens `GET /auth-start?challenge=<SHA-256 of it, base64url>` in a browser.
  2. GitHub returns to `/auth-callback`, which redirects to `prpocket://auth?code=<one-time code>`.
  3. The app sends `POST /auth-exchange { code, verifier }` and gets `{ tokenHash }`.
  4. The app calls `supabase.auth.verifyOtp({ token_hash: tokenHash, type: "magiclink" })`.
  Another app that catches the redirect can't use the code without the verifier.
- GitHub access and refresh tokens stay on the backend, encrypted. **The phone never holds a GitHub token.** Access tokens last 8 hours and are refreshed server-side.
- The phone holds only a Supabase session, sent as `Authorization: Bearer <session>`.
- The user's Anthropic key (for review features) is write-only through the API.
- The key for the chosen AI is saved by the user as a secret in their fork. PRPocket never sees it.
- Every row belongs to a user, enforced with row-level security. A request for another user's id answers `not_found`.

## 3. Shapes

```ts
type Badge = "needs_reply" | "ci_failing" | "conflict" | "bot_review" | "approved" | "ci_waiting" | "stale"
  | "review_requested" | "new_commits";   // only for role "reviewer"
type Role = "author" | "reviewer";        // the user opened it, or someone else did

interface PrSummary {
  id: string;                 // backend id
  owner: string; repo: string; number: number;
  title: string; url: string;
  badges: Badge[];            // most urgent first
  role: Role;
  author?: string;            // only for "reviewer"
  updatedAt: string;          // ISO 8601
  activeRun?: RunView;         // "running" while a team still works on a finished change; GET /runs/:id has its own state
  draft?: boolean;            // only sent when it is one. PrDetail always has it
  muted?: boolean;            // no notifications about it, and nothing in the user's inbox. Missing on one that is on neither list, since there are none anyway
}

interface PrDetail extends PrSummary {
  headSha: string;
  head: { owner: string; repo: string; branch: string };
  threads: { id: string; author: string; isBot: boolean; body: string; path?: string; line?: number; url: string; at: string;
             conversation?: string; resolved?: boolean; outdated?: boolean; // inline comments only; missing when GitHub did not say
             thread?: string; canReply?: boolean; canResolve?: boolean }[]; // the conversation's id on GitHub, and what the user may do in it. canResolve also covers opening it again
  checks: { name: string; state: "passed" | "failed" | "running" | "waiting_approval"; url: string }[];
  setup: SetupReport;         // from packages/agents/src/setup.ts
  oneCommit?: OneCommit;      // set when the PR has several commits that can be combined
  failure?: { outside?: string; hidden?: boolean; step?: string }; // your own PRs, when checks failed: what stopped them if it was not the code ("a download was refused"), or that the project doesn't show their logs, and where the only one stopped
  body: string;               // description, Markdown
  baseBranch: string;
  behindBy: number;           // commits on the base branch that the PR lacks
  reviewers: { login: string; isBot: boolean; state: "requested" | "approved" | "changes_requested" | "commented" | "dismissed" }[];
  labels: { name, color }[]; assignees: string[];
  canTriage?: boolean;        // the user is on the project's team; missing when GitHub did not say
  latestRun?: RunView;        // the active change, or else the newest
  latestQuestion?: RunView;   // the same for questions
  home?: { owner: string; repo: string } | null; // only for "reviewer": where the AI reads this PR. null when the user has no fork
}

interface OneCommit {
  wanted: boolean;            // the project asks for one commit per PR
  commits: number;            // not counting merges
  message: string;            // what the combined commit will say
}

interface ProjectView { owner: string; repo: string; openPulls?: number; openIssues?: number }  // counts are missing when GitHub could not say

interface Board {             // read live, most recently updated pull requests first
  owner: string; repo: string; url: string;
  totalPulls: number; totalIssues: number;
  pulls: { number, title, url, author, isBot, firstTime, updatedAt, additions, deletions, files, comments, labels: { name, color }[],
           stage: "merge" | "review" | "author" | "draft"; // who it waits for
           why: string; since: string }[];
  issues: { number, title, url, author, createdAt, comments, assigned, hasPull, labels }[]; // the 30 newest, on the first page only. hasPull: an open pull request already solves it
  nextIssues?: string;        // send as `after` to GET /projects/:owner/:repo/issues
  next?: string;              // send as `after` for the next page
}

type TicketState = "todo" | "doing" | "done"; // from the status category; the names of statuses are never used
interface JiraView { host: string; project: string; url: string }
interface TicketCard { key: string; url: string; title: string; state: TicketState; assignee?: string; createdAt: string } // assignee: a name in Jira, not a GitHub username

interface IssueView {         // read live
  id: string; owner: string; repo: string; number: number; title: string; url: string;
  open: boolean; body: string; author: string; authorIsBot?: boolean; createdAt: string;
  canTriage: boolean; canClose: boolean; // canTriage: the user is on the project's team
  labels: { name, color }[]; assignees: string[];
  pulls: { number, url, author }[];  // open pull requests that solve it
  comments: { author, isBot, body, at, url }[]; totalComments: number; // the newest ones, oldest first
  ticket?: { key, host, state?: TicketState, assignee?, problem? }; // set when it is a ticket in Jira. problem: why only its title is here
  setup: SetupReport;         // describes `home`
  home?: { owner: string; repo: string }; // the user's fork, if there is one
  branch?: string;            // in `home`, once the AI started
  openUrl?: string;           // GitHub's page for opening the pull request, once something was pushed
  latestRun?: RunView; latestQuestion?: RunView;
}

interface ManageView {        // read live, for an issue or a pull request
  kind: "issue" | "pull"; author: string; state: "open" | "closed" | "merged";
  canTriage: boolean; canClose: boolean; canReopen: boolean;
  canEdit: boolean;           // the title and description
  canDraft: boolean; draft?: boolean; // draft: only for a pull request
  canLock: boolean; locked: boolean;
  milestone?: { number, title };
  assignees: Person[];        // Person is { login, name? }
  requested: Person[];        // asked to review; teams and bots are left out
  suggested: Person[];        // who GitHub thinks knows this code
}

interface WaitingChecks {     // read live
  headSha: string; author: string;
  canApprove: boolean;        // the user can write to the project
  runs: { id: number; name: string; url: string }[];
  files: { path, patch?, additions, deletions, note? }[]; // changed files that decide what runs: workflows first, lock files last
  others: number;             // other changed files
  truncated: boolean;         // a patch above is missing, or GitHub did not list every file
  url: string;
}

interface RunView {
  id: string;
  prId: string;
  issue?: string;             // "owner/repo#12" when it is about an issue, "owner/repo WEB-12" for a ticket; prId is then the issue's id
  mode: "change" | "ask";     // "ask" answers a question and changes nothing
  // "answered" ends a question. "replaced" is a finished change that a follow-up is building on.
  // "aside" is one of two tries, waiting next to the other.
  state: "queued" | "running" | "staged" | "confirmed" | "failed" | "unknown" | "discarded" | "answered" | "replaced" | "aside";
  instruction: string;        // what the user asked; a follow-up also sends the AI the earlier request and result
  report?: {                  // what the AI says it did, on a finished change
    summary: string;
    items: { status: "done" | "partly" | "not_done"; text: string }[];
    tests?: { result: "passed" | "failed" | "not_run"; note?: string };
    unsure: string[];
  };
  answer?: string;            // Markdown, once a question is answered
  readSha?: string;           // only for someone else's PR: the commit the AI read
  replaces?: string;          // the earlier change this one builds on
  model?: "faster" | "stronger"; // the user's choice. Missing when it was left to the AI
  agent?: "codex" | "gemini"; // which AI does it. Missing for Claude, so older apps and backends mean the same
  question?: RunView;         // the last question about a staged change, such as a second opinion. Only from GET /runs/:id
  other?: { id; state; model?; createdAt }; // the other of two tries. Only from GET /runs/:id
  stagedSha?: string;         // only when staged, aside or confirmed
  reason?: string;            // only when failed
  logUrl?: string;
  stages?: { label: string; state: "waiting" | "running" | "done" | "failed"; startedAt?: string; seconds?: number }[]; // live, from GET /runs/:id. Named after what was asked, such as "Adding tests"
  about?: RunAbout;           // missing only when it is no longer known
  branch?: string;            // where a push goes; not for someone else's PR
  follows?: string;           // the earlier run it continues, whether or not it replaces it
  references?: number;        // how many pictures went along; they are deleted once it ends
  team?: string;              // the id of the team it is a part of
  check?: CheckResult;        // what the project's own check said about the change, run by a machine. Only on a team's changes
  createdAt: string;
}

interface CheckResult {
  state: "passed" | "failed" | "not-run";
  older?: boolean;            // it failed before the change as well
  reason?: "too-long" | "not-installed" | "unknown"; // why it did not run
  output?: string;            // the last lines it printed, unless it passed. Written by the project's code
}

interface RunAbout {          // stored with the run, so it stays after the PR closes
  kind: "pr" | "issue";
  owner: string; repo: string;
  number?: number;            // missing on an old run whose PR is gone; owner and repo are then the fork
  ticket?: string;            // the key of a Jira ticket, in place of a number
  title?: string;             // as it was when the run started
}

interface RunLine {           // a run in the history. `asked` and `result` are the first 300 characters
  id, prId, mode, state, about?, branch?, follows?, team?, createdAt; // as in RunView. The app shows a run and its follow-ups as one chat
  asked: string;
  result?: string;            // The AI's summary or answer, or why it failed. Markdown
}

interface RunHistory {
  waiting?: RunLine[];        // finished changes, neither pushed nor discarded. First page only, like the next two
  working?: RunLine[];
  week?: { changes: number; pushed: number; answers: number }; // runs started in the last 7 days
  items: RunLine[];           // the rest, 30 at a time, newest first
  next?: string;              // send as `before` for the next page
}

interface TeamLine {          // a team in a list
  id, prId, about, createdAt, updatedAt; // as in RunView
  // "plan": it waits for the user to approve the plan. "paused": something is in the way, see `problem`.
  state: "working" | "plan" | "paused" | "done" | "stopped";
  // "open": its rounds of fixes are used up and something is left. "unclear": the review had no verdict.
  // "taken": the user went on with the change in a run of their own. "user": the user stopped it.
  why?: "ready" | "open" | "unclear" | "pushed" | "discarded" | "taken" | "user"; // once it is over
  problem?: { code: string; message: string }; // a code of section 5, or `failed` (the run failed) or `internal`
  role: "planner" | "coder" | "reviewer"; // who works now, or did last
  because?: "check" | "review"; // on a round of fixes: who found something
  helpers: { planner: Agent | null; coder: Agent; reviewer: Agent | null }; // null: left out
  asked: string;              // the first 300 characters of the task
}

interface TeamView extends TeamLine {
  task: string;
  plan?: string;              // as the Planner wrote it, or as the user changed it
  rounds: number; maxRounds: number; // rounds of fixes used, of how many
  references?: number;
  tasks: {                    // in order, the current one last
    role, because?, agent: Agent;
    state: "working" | "done" | "failed" | "stopped";
    runId?: string;           // missing until its run could be started
    startedAt: string; endedAt?: string;
    said?: string;            // the plan, or the review without its verdict. Markdown
    report?, check?, reason?, stages?; // as in RunView. While the check runs, the running stage is "Running the project's check"
    verdict?: { ready: boolean; points: string[] };
  }[];
  change?: { runId: string; state: RunView["state"]; branch?: string }; // the newest change, to read and push with /runs/:id
}
```

`RunView` is built from the adapter's `RunStatus`; `confirmed` is added by the backend. The `RunHandle` stays on the server.

### Questions and follow-ups

- `another: true` starts the same task over, next to a finished change that was not pushed. That change becomes `aside`, and `RunView.other` on each names the other. At most two. Pushing one discards the other; when one fails or is discarded, the other is current again. Neither is told about the other. The second can be by another agent than the first.
- A question runs next to a change, one of each per PR. It never blocks updating or combining the branch.
- A follow-up to a change that isn't pushed yet starts from that change's staging branch and takes its place (`replaced`). If the follow-up fails or is discarded, the earlier change is `staged` again. Its branch is deleted once the follow-up is pushed.
- It is refused with `branch_moved` when the PR branch changed since that change, because the result could undo someone's commits.
- A follow-up to anything else starts from the PR branch, with the earlier request and result as background.
- Both need version 6 of the workflow or newer, except follow-ups that start from the PR branch. An older copy gets `setup_incomplete`.
- A reply to a follow-up that failed goes on from the change that came back.
- A question about a change that isn't pushed yet reads that change's staging branch, and the AI is told how to see exactly what it changed. A second opinion is such a question, with a text the app writes. The change shows it as `question`.

### Choice of agent

The agents are `claude`, `codex` and `gemini` (`packages/agents/src/agents.ts`). The app keeps the user's choice on the phone and sends it with each request that depends on it: `?agent=` on the paths under `/prs/:id` and `/issues/:id`, and `agent` in the body that starts a run. Without it, Claude is meant.

- `setup.version` is the workflow's version in the fork, and `setup.agents` lists the agents that have a key there. `setup.ready` is about Claude, as it always was; the app works out the others from these two.
- Codex and Gemini need version 8 of the workflow. An older copy gets `setup_incomplete`.
- They can't merge. The app doesn't offer them a merge conflict, and the workflow tells them to change nothing and say so. Only Claude resolves conflicts.
- Gemini's program refuses to edit build files (`package.json`, lock files, `pom.xml`, Gradle files, `Dockerfile` and the like) and runs only the project's check, without pipes or redirects. The backend tells it so with each change. It also puts a backslash before each `@` in the task, or the program would take `@Test` for a file to attach.
- A follow-up may use another agent than the run it replies to.

### Pictures and videos

A task can have up to 6 pictures and one video. The phone makes small JPEGs of them: at most 1600 pixels a side, drawn anew so that no location stays in them, and up to 8 moments of the video. The video itself is never uploaded.

1. When the user sends the task, the app uploads each with `POST /references`: `{ data }` is the JPEG as base64, at most 1,400,000 characters, and `frame: true` marks a moment of a video. The answer is its id. Per user, the newest 28 that no run uses are kept.
2. `references` in the body that starts a run names up to 14 of them, in any order: the AI gets them in the order they were uploaded. The backend ties them to the run. If one is gone, nothing starts (`invalid_request`), and after any other failure they can be used again.
3. The workflow only learns how many there are. Its job asks for them with `POST /references/fetch`, a body `{ run }` and a token that GitHub signs for that job. The backend checks the signature, issuer, audience and expiry, and that the token names the run's repository, `prpocket-fix.yml`, a start by hand or by the app, and the user themselves. It then asks GitHub what that workflow run is called, which ties it to this run. Any other caller gets the same `not_found`.
4. They are deleted when the run ends or is discarded, with the run or the account, and by a timer after 23 hours at the latest.

They need version 9 of the workflow (an older copy gets `setup_incomplete`), and can't go along on someone else's pull request (`invalid_request`).

### Teams

A team puts up to three AIs on one task, each with its own job, and lets a machine test the change in between.

| Who | Does | As |
|---|---|---|
| Planner | Reads the task and the code, writes a plan. Then the team waits for the user to approve it | A question |
| Coder | Makes the change, and later the fixes | A change, and follow-ups to it |
| Tester | Runs the project's own check on the finished change | A job in the Coder's workflow run, without an AI |
| Reviewer | Reads the change against the task and the plan, and ends with a verdict | A question about the change |

- If the check fails, and it didn't fail before the change, the Coder gets its last lines. If the Reviewer wants something fixed, the Coder gets the points. After 2 such rounds in total the team is `done` with `why: "open"`. So a team takes 1 to 7 runs: 3 to 7 with everyone.
- It never pushes and never posts. The user reads and pushes its change like any other. Doing that, discarding it or going on with it in a run of their own ends the team.
- It moves on when anyone asks for it (`GET /teams/:id`), and otherwise by the database's timer every 2 minutes, also without notifications. Each step happens once, however many ask at the same time.
- When a step can't start or a run fails, the team is `paused` until the user tries again or stops it.
- One team per pull request or issue that isn't over, and none starts while a run is open there (`run_active`).
- Its pictures are kept for the whole team, but for 23 hours at most. Only its current run can fetch them.
- `/runs` lists its runs with `team` set, so an app can show the team in their place. They write no news of their own.
- It needs version 10 of the workflow, and a key for each AI that takes part. An older copy, or a missing key, pauses it with `setup_incomplete`. It is for the user's own pull requests and issues only.

### Choice of model

`model` is `faster` or `stronger`: Haiku or Opus for Claude, less or more thinking for Codex, Flash-Lite or Pro for Gemini. Without it, Codex uses its own default and Gemini uses Flash. Claude Code chooses: at the time of writing Sonnet for a `claude setup-token` token and Opus for an API key. The workflow holds the names, as the makers' aliases, so they follow new models. It needs version 7 of the workflow. An older copy gets `setup_incomplete` when a model was chosen, and otherwise works as before.
- The report and answer come from the run's log, which anyone can read on a public fork. The backend stores them with the run.

`role=reviewer` lists open PRs by other people where the user's review was requested, that the user already reviewed, or that are in the user's own repositories. The default is `author`. Changes by an AI and updating or combining the branch are refused on them (`invalid_request`), because the branch belongs to someone else.

Questions are allowed on them (`mode: "ask"`). The AI runs in `home`: the project itself when the user's own account owns it, or else the user's fork. `setup` describes `home`, and `POST /prs/:id/setup` opens the setup PR there. A question about someone else's PR uses the workflow's `read` job, which can write nowhere. The answer is about `readSha`, so compare it with `headSha` to see if the PR has moved on.

`review_requested`: the user was asked and has not reviewed since. `new_commits`: the PR has commits newer than the user's last review.

`needs_reply` means the latest comment that isn't from the user or a bot has no later reply or commit from the user. `bot_review` means a bot's review still requests changes and the user has not commented or committed since.

### Projects

A user can add up to 20 public projects and see everything open in each. Only the names are stored.

`stage` counts only reviews by the project's owner, members and collaborators, never by bots. In order: a draft is `draft`; a conflict, failing checks or an unanswered request for changes is `author`; a standing approval with no newer commits is `merge`; everything else is `review`. It is a guide, not the project's own merge rules.

Opening a pull request from a project stores it like the others, so all of `/prs/:id` works, but it is on neither list. It is forgotten 30 days after it was last opened, unless GitHub puts it on a list first.

### Release notes

`GET /projects/:owner/:repo/changes` lists what was merged into the default branch since the latest release, for any public project. It only reads: nothing is stored or posted.

```ts
interface ReleaseNotes {
  owner: string; repo: string;
  release?: { tag: string; url: string };   // missing: no release yet, so it is about the last 30 days
  since: string;
  total: number;              // the groups have at most 100 of them
  groups: { title: string; pulls: { number, title, url, author }[] }[];   // only those with something in them
  thanks: string[];           // logins, without bots
  markdown: string;           // all of it, ready to paste. Empty when nothing was merged
}
```

- Drafts and pre-releases don't count as a release. `since` is the time of the release's commit, so what was merged before it was published isn't lost.
- The groups are "New", "Fixed", "Docs", "Dependencies and upkeep" and "Other", by the start of the title (`fix: …`), then by the labels.
- Titles are other people's text. In `markdown` they are escaped, so they can't add links, pictures or mentions.

### Looking after a project

These need a role on the project, which the backend reads from GitHub each time. They also need PRPocket's GitHub App on the project; without it GitHub refuses, and the answer is `setup_incomplete`. Each works for any public project, added or not.

- Closing a pull request never merges it. It is closed first and the message posted after, so a refusal leaves no message. `comment: "failed"` means it is closed but the message may be missing.
- A closed pull request can't be read under `/prs/:id`. Reopening it answers the `id` to read it by, which can be a new one.
- **Waiting checks.** GitHub holds back the workflows of new contributors until someone with write access allows them. Allowing them runs the pull request's code on the project's machines. So the app first shows `files` and says what else changed, and with `truncated` it asks the user to open GitHub first. The request names the commit and the runs that were shown: nothing else starts, and a pull request that moved is `branch_moved`. Only `pull_request` runs are offered. The other kinds can hold the project's secrets, so they are left to GitHub's page.
- **Who may do what.** The author of a pull request can edit its text, make it a draft and close it. Labels, people, milestones and locking are for the project's team. Everyone can comment and react.
- **Without PRPocket's GitHub App on the project** none of this works from the app. `GET /me` lists the accounts that have it, so the app knows before it asks, and leads to GitHub's page instead.
- `files` is chosen by name (`packages/github/src/build-files.ts`). It is a help for reading, not a guarantee: tests and other code run too.

### Issues

Starting a run on an issue makes a branch in the user's fork at the project's latest commit, and the run then works like one on a pull request. `confirm` pushes to that branch. Nothing is opened on the project: the user does that at `openUrl`. Until something is pushed, each new change first moves the branch to the project's latest commit, unless a finished change is waiting.

### Tickets in Jira

Some projects turn GitHub's issues off and use a public Jira. PRPocket reads those without signing in, and never writes there.

- Only `<name>.atlassian.net`, `<name>.jira.com` and `issues.apache.org` are contacted.
- A project's Jira is found from the titles and links of its merged pull requests, at the first `GET /projects/:owner/:repo/tickets`, and stored with the project. The user can choose another one, or say there is none.
- An opened ticket is an `IssueView` with `ticket` set. `number` is the number in its key, `body` and the comments are turned into Markdown, `labels` is empty, and `canTriage` and `canClose` are false. `pulls` are open pull requests that name its key; the user's own only when the title does.
- Runs, setup and `DELETE /issues/:id` work as for an issue. The branch starts with the key (`WEB-12-dark-mode`), and so does the title in `openUrl`. Answering and closing are refused (`invalid_request`).
- When Jira doesn't answer, a ticket the user opened before still has its title, branch and runs, and `ticket.problem` says what is missing.

### Assigned to the user

`GET /projects/assigned` answers what is open and assigned to the user: issues in any public project on GitHub, and tickets in the public Jiras of their projects.

```ts
interface AssignedView {
  items: {                    // newest activity first, up to 30 from GitHub and 30 from each Jira
    owner: string; repo: string; number: number; title: string; url: string;
    createdAt: string; updatedAt: string;
    labels: { name, color }[]; // empty for a ticket
    ticket?: string;          // its key; `number` is then the one in it
    state?: TicketState;      // only for a ticket
    startedId?: string;       // its id under /issues, once a run was started on it
    pull?: {                  // an open pull request that is about it, the user's own first
      number, url, author, mine: boolean;
      id?: string;            // under /prs, when it is on the user's list
    };
  }[];
  more: boolean;              // there are more than these
  jiras: {                    // those that the user's projects use
    host: string;
    project: { owner, repo }; // one of these projects, to choose the name with
    name?: string | null;     // the user's name there. null: they have none. Missing: they didn't say yet
  }[];
  problems: { source: string; message: string }[]; // "GitHub" or a Jira's host. The rest is still in `items`
}
```

- PRPocket reads Jira without signing in, so the user says once who they are in each. Until then that Jira isn't asked. A project's Jira counts once it is known, which is after its tickets were first read.
- `GET .../jira/people` lists who has tickets there, from the 100 with the newest activity. `PUT .../jira/me` takes an id from that list, or a name or username as it is written there; it has to belong to exactly one person who has a ticket. It counts for all of the user's projects in that Jira, and is removed with the project's link to it.
- An issue is covered by a pull request that says it closes it. The user's own also counts when it only mentions the issue, in the same project. For a ticket, someone else's has to name its key anywhere, and the user's own in the title. The 20 newest tickets of each Jira are looked up.
- One request to GitHub, one to each Jira with at most 5 seconds, and one more to GitHub for each Jira that has tickets. A `401` from GitHub is the only failure that stops the whole answer.
- The app asks again after 5 minutes, after a change, or when the user pulls down. Nothing here is news in the inbox.

### Profiles

```ts
interface ProfileRepo {
  owner: string; repo: string;
  description?: string; language?: string;
  color?: string;                   // the language's, six hex digits without "#"
  stars: number; forks: number; isFork: boolean;
}
interface ProfileView {
  login: string; isYou: boolean;
  name?: string; bio?: string; company?: string; location?: string;
  website?: string;                 // http or https
  since?: string;                   // when they joined GitHub
  followers?: number; following?: number; starred?: number; repositories?: number;
  pinnedByStars: boolean;           // nothing is pinned, so `pinned` has the most starred
  pinned: ProfileRepo[]; recent: ProfileRepo[];     // up to 6 each
  organizations?: string[];
  contributions?: {                 // the last year
    from: string;                   // the first day, "2026-01-31"
    counts: number[];               // one for each day up to today
    levels: string;                 // GitHub's shade for each day, "0" to "4"
    total: number; reviews: number; // public work only
    hasPrivate: boolean;
  };
  pulls?: {                         // public pull requests of the last year
    opened: number; merged: number;
    elsewhere: number;              // merged in projects of others
    projects: { owner: string; repo: string; merged: number; stars: number }[];   // the first 12
    projectCount: number;
    counted: number;                // projects are counted from this many, the newest (at most 300)
  };
}
interface MergedLately {            // the user's own pull requests, merged in public projects in the last 30 days
  pulls: { owner: string; repo: string; number: number; title: string; url: string; mergedAt: string }[];   // newest first, at most 100
  total: number;                    // can be more than in the list
}
```

- Read from GitHub each time, and stored nowhere. The app keeps the user's own on the phone, to show it at once.
- Three GraphQL requests and one REST request at the same time. Every optional field can be missing: GitHub had nothing, refused it, or didn't answer that part. Only without the person themselves is there an error.
- **Public only, for the user's own profile too.** Private repositories are left out, and private work is taken out of `total` and `reviews`. GitHub mixes it into the days without saying which. Then `hasPrivate` is true, and the app says so. Organisations come from REST, because GraphQL adds memberships that aren't public.
- `MergedLately` is one search each time, also stored nowhere. The app shows the newest 10, and makes a text of the last 7 days that the user can share. It hides the section when there is nothing, or when the backend doesn't know the route.
- Following someone needs the "Followers" permission, which PRPocket doesn't ask for. The app opens GitHub for that.

## 4. Endpoints

The app sends `x-region` with every request, so the functions run in the database's region and not near the phone: one page takes several questions to the database, and each would make the long trip. Every answer carries `Server-Timing`: `total`, `user` (when the session was checked) and `start` (only when the function had to start first), in milliseconds. While developing, the app prints them in the Expo window.

All are Supabase edge functions under `/functions/v1`, JSON in and out.

| Method and path | Body | Answers |
|---|---|---|
| `GET /me` | | `{ login, installations: string[], hasAnthropicKey }` |
| `GET /prs?cursor=&role=` | | `{ items: PrSummary[], nextCursor?, syncedAt }` |
| `POST /prs/refresh` | | `{ syncedAt }` (at most once a minute) |
| `GET /prs/:id` | | `PrDetail` |
| `GET /prs/:id/files` | | `{ headSha, files: { path, patch?, additions, deletions, note? }[], truncated, url, lineComments }`: the whole change, to read before a review. `note` says what the patch doesn't show, such as the name a file had before. `lineComments` is how many comments on lines a review may have (50); a backend without it would ignore them |
| `POST /prs/:id/review` | `{ event: "approve" \| "request_changes" \| "comment", body, headSha, comments?: { path, line, side: "LEFT" \| "RIGHT", body }[] }` | `{ url }`: posts a review as the user, with its comments on lines, in one request to GitHub. `branch_moved` when the PR is no longer at `headSha`. See [Comments on lines](#comments-on-lines) |
| `POST /prs/:id/conversations/:thread/reply` | `{ body }` | `{ url }`: posts a reply as the user. `not_found` when the conversation is not on this PR |
| `POST /prs/:id/conversations/:thread/resolve` | `{ resolved: boolean }` | `{ resolved }`: resolves the conversation, or opens it again. Answers without a change when it is already so |
| `GET /prs/:id/checkup` | | `{ items: { id, status: "ok" \| "warn" \| "unknown", title, detail, url?, ask? }[] }`: what the project expects of a PR, checked by rules, not AI |
| `GET /prs/:id/tickets` | | `{ tickets: (Partial<TicketCard> & { key, url, main: boolean })[] }`: up to 5 Jira tickets that the description links to or the title names. `main`: the title names it. Only `key` and `url` when Jira could not say more |
| `PUT /prs/:id/mute` | `{ muted: boolean }` | `{ muted }`: stops the notifications about it and its news in the inbox, or starts them again. See [Choosing](#choosing-what-to-hear-about) |
| `POST /prs/:id/setup` | | `{ url, check }`: opens (or finds) a PR in the fork that adds the workflow; `check` is the command the AI will run, or null |
| `POST /prs/:id/update-branch` | | `{ updated }`: merges the original project's base branch into the PR branch, as the user. Refused while a run is working on the PR |
| `POST /prs/:id/runs` | `{ instruction, requestKey, includeFailures?, mode?, follows?, model?, agent?, another?, references?: id[] }` | `RunView`. `includeFailures: true` adds the failing checks' output to the instruction. `mode: "ask"` only asks. `follows` is the run this replies to. See [Questions and follow-ups](#questions-and-follow-ups). `model`: see [Choice of model](#choice-of-model). `references`: see [Pictures and videos](#pictures-and-videos) |
| `GET /projects` | | `{ items: ProjectView[], suggestions: { owner, repo }[], issues: { id, owner, repo, number, title, url }[] }`: `issues` are those a run was started on. A Jira ticket among them has its key in `ticket` |
| `GET /projects/assigned` | | `AssignedView`. See [Assigned to the user](#assigned-to-the-user) |
| `PUT /projects/:owner/:repo` | | `ProjectView`. `not_found` when it is private or doesn't exist |
| `DELETE /projects/:owner/:repo` | | `204` |
| `GET /projects/:owner/:repo?after=` | | `Board` |
| `GET /projects/:owner/:repo/issues?after=&filter=` | | `{ total, issues, next? }`: 30 at a time, newest first. `filter=free` leaves out issues with an assignee, `filter=starter` keeps those labelled for newcomers |
| `GET /projects/:owner/:repo/changes` | | `ReleaseNotes`. See [Release notes](#release-notes) |
| `POST /projects/:owner/:repo/pulls/:number` | | `{ id }`: makes the pull request available under `/prs/:id`. Only for added projects |
| `POST /projects/:owner/:repo/issues/:number` | | `{ id }`: makes the issue available under `/issues/:id`. Only for added projects |
| `GET /projects/:owner/:repo/tickets?after=&filter=` | | `{ jira: JiraView \| null, tickets: TicketCard[], total?, next? }`: Jira tickets that aren't done, 30 at a time, newest first. `filter=free` keeps those nobody has. `jira` is null when none is known. Only for added projects, as are the next three |
| `POST /projects/:owner/:repo/tickets/:key` | | `{ id }`: makes the ticket available under `/issues/:id` |
| `PUT /projects/:owner/:repo/jira` | `{ url }`: a link to any ticket, board or project there | `{ jira: JiraView }`. `invalid_request` when it can't be read without signing in |
| `DELETE /projects/:owner/:repo/jira` | | `204`: the project has no Jira, so don't look for one again |
| `GET /projects/:owner/:repo/jira/people` | | `{ host, name?, people: { id, name }[] }`: who has tickets in the project's Jira, by name. `name` as in `AssignedView` |
| `PUT /projects/:owner/:repo/jira/me` | `{ person }`: an id, a name, or `null` for nobody | `{ host, name }`: who the user is in that Jira. `invalid_request` when nobody there, or more than one, goes by it |
| `GET /projects/:owner/:repo/labels/:number` | | `{ canTriage, all: { name, color, description? }[], on: string[] }`: the project's labels, and the names of those this issue or pull request has |
| `POST /projects/:owner/:repo/labels/:number` | `{ add?, remove? }`: names | `{ labels }`: what it has now. A name the project doesn't have is refused, never created |
| `GET /projects/:owner/:repo/manage/:number` | | `ManageView` |
| `GET /projects/:owner/:repo/people?q=` | | `{ people: Person[] }`: up to 20 who can be assigned, by login or name |
| `POST /projects/:owner/:repo/assignees/:number` | `{ login, on }` | `{ people }`: who is assigned now |
| `POST /projects/:owner/:repo/reviewers/:number` | `{ login, on }` | `{ people }`: who is asked to review now |
| `POST /projects/:owner/:repo/state/:number` | `{ state: "open" }` or `{ state: "closed", body? }` | `{ state, id?, comment?: "posted" \| "failed" }`: reopens an issue or pull request, or closes a pull request without merging. Issues are closed with `/issues/:id/close` |
| `GET /projects/:owner/:repo/text/:number` | | `{ title, body }`: the whole text, for editing. `PrDetail.body` can be cut short |
| `POST /projects/:owner/:repo/text/:number` | `{ title, body, was: { title, body } }` | `{ title, body }`. `branch_moved` when the text on GitHub is no longer `was` |
| `POST /projects/:owner/:repo/draft/:number` | `{ draft: boolean }` | `{ draft }`: makes a pull request a draft, or marks it as ready for review |
| `POST /projects/:owner/:repo/comments/:number` | `{ body }` | `{ url }`: posts a comment as the user |
| `POST /projects/:owner/:repo/comment/:number` | `{ comment, body }` or `{ comment, delete: true }` | `{ deleted }`: rewrites or deletes one of the user's own comments. `comment` is its `id` in `PrDetail.threads` |
| `POST /projects/:owner/:repo/reactions/:number` | `{ comment, content, on }` | `{ on }`: adds a reaction to a comment, or takes it back. `content` is one of GitHub's eight, such as `+1` or `heart` |
| `POST /projects/:owner/:repo/lock/:number` | `{ locked: boolean }` | `{ locked }`: lets only the project's team comment, or everyone again |
| `GET /projects/:owner/:repo/milestones/:number` | | `{ milestones: { number, title }[] }`: the open ones |
| `POST /projects/:owner/:repo/milestones/:number` | `{ milestone: number \| null }` | `{ milestone }` |
| `GET /projects/:owner/:repo/waiting/:number` | | `WaitingChecks` |
| `POST /projects/:owner/:repo/waiting/:number` | `{ headSha, runs: id[] }` | `{ started }`: starts those checks. `branch_moved` when the pull request is no longer at `headSha` |
| `GET /issues/:id` | | `IssueView` |
| `GET /issues/:id/pull` | | `{ title, body, template, url }`: a start for the text of the pull request: the project's template (`template: true`) with the issue filled in, or what the AI reported. `url` is GitHub's page for opening it, to which the app adds the text. `invalid_request` before there is a branch |
| `GET /issues/:id/similar` | | `{ items: { number, title, url, state: "open" \| "done" \| "closed", at }[] }`: at most 3 issues of the same project, open or closed, that share at least three telling words of the title (both, if it has two). `done` was closed as solved. `at` is when it was closed, or opened if it is open. One GitHub search, no AI. Always empty for a ticket. The app asks once per visit and shows nothing when it fails |
| `POST /issues/:id/comments` | `{ body }` | `{ url }`: posts an answer as the user |
| `POST /issues/:id/close` | `{ reason: "completed" \| "not_planned" }` | `204` |
| `POST /issues/:id/runs` | As for a pull request, without `includeFailures` | `RunView` |
| `POST /issues/:id/setup` | | As for a pull request |
| `DELETE /issues/:id` | | `204`: takes it off the list. Its branch is deleted only when nothing was pushed to it. `run_active` while a run is open, a question too |
| `GET /runs?before=&filter=` | | `RunHistory`: all the user's runs. `filter` is `changes` or `questions` and applies to `items` only |
| `GET /runs/:id` | | `RunView` |
| `DELETE /runs/:id` | | `204`: forgets a finished run. Nothing changes on GitHub. `run_active` while it is working or waiting, or while a later change that builds on it is |
| `GET /runs/:id/earlier` | | `{ items: RunLine[] }`: what was said before in the same chat, oldest first, at most 20. A deleted run ends it |
| `GET /runs/:id/diff` | | `{ stagedSha, files: { path, patch?, additions, deletions, note? }[], merge?: { from, otherFiles }, truncated, message?, compareUrl, oneCommit? }`. `message` is what the pushed commit will say |
| `POST /prs/:id/squash` | `{ headSha }` | `{ headSha }`: combines the PR's commits into one, as the user. Replaces the branch's history |
| `POST /prs/:id/rerun` | `{ headSha, push?: true }` | `{ started, headSha }`: asks GitHub to restart the failed checks. `started: false` means that it doesn't let the user, and nothing happened. With `push`, the last commit is saved again as the user, with the same files, message and parents, in its place on the branch: that starts every check. Refused when that commit is someone else's |
| `POST /runs/:id/confirm` | `{ stagedSha, oneCommit? }` | `RunView` |
| `POST /runs/:id/discard` | | `RunView` (gives up on a run; the PR is untouched). While the AI works, this also stops its job on GitHub |
| `POST /runs/:id/keep` | | `RunView`: makes a try that was set aside the current one, and sets the other aside. `run_active` while the AI is still working on the other |
| `GET /teams` | | `{ items: TeamLine[] }`: the 50 that changed last. Doesn't ask GitHub |
| `POST /teams` | `{ prId \| issueId, instruction, requestKey, helpers, includeFailures?, references?: id[] }` | `TeamView`. See [Teams](#teams). When its first run can't start, it is there and `paused` |
| `GET /teams/:id` | | `TeamView`. Moves it on when its current run has ended |
| `POST /teams/:id/approve` | `{ plan? }`: at most 6,000 characters | `TeamView`. Without `plan`, the Coder follows it as it is |
| `POST /teams/:id/stop` | | `TeamView`. A finished change stays, to be read, pushed or discarded |
| `POST /teams/:id/again` | | `TeamView`: goes on after a problem |
| `DELETE /teams/:id` | | `204`: forgets a team that is over, with its runs. `run_active` while it works or its change waits. Nothing changes on GitHub |
| `POST /references` | `{ data, frame?: boolean }` | `201` `{ id }`: keeps a picture for the next run. See [Pictures and videos](#pictures-and-videos) |
| `POST /references/fetch` | `{ run }` | `{ files: { data, frame? }[] }`. Only for the job of that run, which sends GitHub's token instead of a session |
| `PUT /me/anthropic-key` | `{ key }` | `204` |
| `DELETE /me/anthropic-key` | | `204` |
| `PUT /me/push-token` | `{ expoToken }` | `{ welcome: "sent" \| "failed" \| "not_needed" }`: sends notifications to this phone, starting with one that shows they arrive |
| `DELETE /me/push-token` | `{ expoToken }` | `204` |
| `GET /me/notifications` | | `{ kinds: { claude, comments, reviews, checks, conflicts, approvals } }`: each `true` or `false`. An older backend answers as for `GET /me`, without `kinds` |
| `PUT /me/notifications` | `{ kind, on: boolean }` | The same, as it is now. `invalid_request` for a kind it doesn't know |
| `GET /me/profile` | | `ProfileView` of the user |
| `GET /me/merged` | | `MergedLately` of the user |
| `GET /me/people/:login` | | `ProfileView` of anyone on GitHub. `not_found` when no person has this name, which includes organisations and bots |
| `GET /me/news?before=&filter=unread` | | `{ items: NewsItem[], unread, next? }`: the user's inbox, newest first, 30 at a time. `before` is the `next` of the page before. `unread` counts all of it. See [The inbox](#the-inbox) |
| `PUT /me/news` | `{ ids \| prId \| runId \| teamId \| until, as: "read" \| "unread" \| "done" }` | `204`. Marks news, named in exactly one way. `done` clears it |
| `POST /watch` | | `202`. Only for the database's timer, which sends its own key |
| `DELETE /me` | | `204`, removes all stored data and tokens. Backends from before the inbox answer `DELETE` on any path under `/me` this way, so nothing new may use that method there |

There is no merge endpoint, by design.

Rules:
- `requestKey` is a UUID made by the phone. Repeating a request returns the same run, so a retry never starts the AI twice.
- One active run per PR or issue.
- When GitHub's answer to a push is lost, the backend looks at the branch. If that doesn't settle it, the message says to look on GitHub first, and nothing is sent again by itself.
- `confirm` moves the branch only if the staging branch is still at the `stagedSha` the user reviewed, and the PR branch hasn't moved. It never forces, with one exception: `oneCommit: true`, chosen by the user on the confirm step, replaces the branch's history with a single commit holding exactly the reviewed files. That, `squash` and `rerun` with `push` are the only places history is rewritten. They name the commit they expect to replace, so newer work is never overwritten, and are refused when someone else's commits would lose their author. Otherwise the branch gets one new commit made by the user, with exactly the reviewed files, so the AI is not its author.
- When the AI merged the project's base branch, `merge` is set and `files` has only the files where the result differs from putting both sides together. `otherFiles` counts the rest. If that can't be told for certain, every file is listed.
- A diff with `truncated: true` or a file without `patch` must link to GitHub before Confirm is offered.

### Comments on lines

`side` is `RIGHT` for added and unchanged lines, with the line's number in the new file, and `LEFT` for removed ones, with its number in the old file. The backend reads the PR's files again and refuses the whole review (`invalid_request`) when a line isn't in what `GET /prs/:id/files` shows, so nothing is posted by halves. Up to 50 comments, 5,000 characters each. `comment` needs no `body` when there are comments on lines; `request_changes` always does. A suggested change is an ordinary comment holding a GitHub `suggestion` block.

These writes, and the two on conversations, are sent to GitHub once and never repeated by the backend. `setup_incomplete` means GitHub refused because the app isn't installed on the project; `github_error` means it may have worked, so the user has to look first.

## 5. Errors

`{ "error": { "code": string, "message": string } }`

| Code | HTTP | The app should |
|---|---|---|
| `unauthenticated` | 401 | Sign in again |
| `not_found` | 404 | Go back to the list |
| `setup_incomplete` | 409 | Show the setup checklist |
| `run_active` | 409 | Show the running job |
| `branch_moved` | 409 | Refresh, and offer to run again |
| `staged_changed` | 409 | Reload the diff |
| `invalid_request` | 400 | Show the message |
| `rate_limited` | 429 | Wait for `Retry-After` |
| `github_error` | 502 | Offer to retry |
| `jira_error` | 502 | Offer to retry. Only Jira is affected |

Messages never contain tokens or keys.

## 6. Keeping data fresh

- **Polling (upstream):** find open PRs with search (`is:pr is:open author:<login>`), then fetch those whose `updatedAt` changed. Check runs can change without it, so refresh checks for PRs that are failing, waiting or running. Start at every 5 minutes for active users and tune against rate limits.
- **Webhooks (fork):** `workflow_run`, `push`, `installation`, `installation_repositories`. Verify `X-Hub-Signature-256`, ignore a repeated `X-GitHub-Delivery`, and reply before doing slow work.
- GitHub does not redeliver failed webhooks, so polling also covers runs that are still open.
- The phone shows what it last knew, then refreshes: on open, on pull-down, on the way back to a page (unless that was read in the last 20 seconds and nothing was changed since) and on a push notification. It polls `GET /runs/:id` while a run is on screen.
- Resolving a conversation, replying in one, labels, people and deleting a run show on the phone at once. When the server refuses, the app takes it back and says so. Pushing, reviewing, closing and reopening always wait for the answer.
- A refresh looks at all quiet pull requests in one GraphQL request (`glance.ts`). One whose commit, conflict and check counts are the same as last time is not read again, for at most two hours.
- `GET /prs/:id` starts reading the checks of the commit it saw last before it knows that this is still the newest one, and reads them again when it isn't.
- A fork whose setup is complete is taken as complete for an hour (`setups.ts`). Starting a run always checks, and a refusal with `setup_incomplete` ends that hour.
- `GET /runs` answers from the database and never asks GitHub. The app then asks `GET /runs/:id` about the runs that are working, three at a time, every 10 seconds while the AI's tab is open and once elsewhere. This also settles runs that ended while the app was closed.

## 7. Push notifications

Data: `{ kind, prId?, runId?, teamId? }`. `kind` is a badge (`needs_reply`, `review_requested`, `new_commits`, `ci_failing`, `conflict`, `approved`), `run`, `team`, `several`, `signed_out` or `welcome`. The app opens the team or the run, or else the PR. The text names the repo and the PR's number and title, but quotes no comment and nothing Claude said, since it can appear on a lock screen.

- A timer in the database (`pg_cron`) calls `POST /watch` every 2 minutes, and only while someone has notifications on or a team works. It moves the teams on first. A team is told about when its plan is ready, when it is done and when it can't go on, but not when that happened while the app looked. Runs are followed each time, pull requests every 5 minutes.
- Only a badge a PR didn't have before is news. What the user already saw in the app isn't sent. A second comment on a PR that already needs a reply is not told again.
- More than 3 PRs with news at once become one notification.
- When GitHub needs a new sign-in, one notification says so and the phone is forgotten until the app is opened again.
- Expo's delivery receipts are not read. A phone Expo calls unregistered is removed at the next send.

### Choosing what to hear about

| `kind` | Turns off |
|---|---|
| `claude` | `run`, `team` |
| `comments` | `needs_reply` |
| `reviews` | `review_requested`, `new_commits` |
| `checks` | `ci_failing` |
| `conflicts` | `conflict` |
| `approvals` | `approved` |

- A choice belongs to the user, so it counts for all their phones, and it stays when notifications are turned off or the user signs out. Everything starts on. `signed_out` and `welcome` can't be turned off.
- Muting a pull request stops everything about it except `run` and `team`, which the user asked for. It ends when the user unmutes it, or when the pull request leaves the inbox.
- What happened while something was off is never told later. The backend goes on looking, so most of it is no longer news. After something is turned on again, a change is told only when the backend read the pull request since then without it. So news from the first few minutes after turning it on can be missed too; the app shows it as always.
- Before `claude` is turned on, runs that ended in the meantime are settled, so they are not told either.

### The inbox

What PRPocket itself found out, kept as a list (`_shared/news.ts`). GitHub's own notifications can't be read by a GitHub App.

```ts
interface NewsItem {
  id: string;
  kind: "needs_reply" | "review_requested" | "new_commits" | "ci_failing" | "conflict" | "approved"  // about a pull request
    | "change_ready" | "answered" | "no_change" | "no_answer"                                       // a run ended
    | "team_plan" | "team_done" | "team_stuck";                                                     // a team needs the user
  text: string;               // what happened, in one line. The words of the notification, so an app can show a kind it doesn't know
  prId: string;               // for a run on an issue, the issue's id
  runId?: string;             // set for a run: open that. For a team, its newest run
  teamId?: string;            // set for a team: open that
  agent?: "codex" | "gemini"; // who did it. Missing for Claude
  about?: RunAbout;           // repository, number and title
  at: string;                 // when it happened, or when it was found if GitHub doesn't say, as for checks and conflicts
  read: boolean;
  open: boolean;              // false when the pull request left the user's lists: the app has no page for it, GitHub has
}
```

- News is written wherever it is found: when the inbox is refreshed by the app or the timer, when `GET /prs/:id` reads a pull request, and when a run ends while anyone asks about it. So it also works with notifications off. Each event has a key made from what was known before it, and a user can have a key once, so two phones and the timer never write the same event twice.
- It follows the same rule as notifications: only what a pull request didn't need before is news. The first look at a list writes nothing. News is not shortened to "several".
- **Choices and muting.** A kind that is turned off sends no notification, but still appears here, because the list disturbs nobody. A muted pull request writes nothing, except for runs. What happened while it was muted is not written later.
- `prId` marks what is news about the pull request itself, not about runs on it. `until` marks everything up to that time, so news that arrives meanwhile stays unread. The app marks news read when it opens the pull request or run, also from a notification.
- Like a notification, it holds no comment text and nothing the AI said.
- Deleting a run deletes its news. The regular tidying in the database deletes news 30 days after it was read or cleared, and all news after 90 days.

## 8. To test before building on it

Tested on 22 Dec 2026 with a real app token (device flow): on a public repo without the app, the PR, its comments endpoint (no comments to read) and check runs could be read; PR search found the user's PRs; on the installed fork, workflow state and secret names could be read. The test upstream repo belongs to the user's own organisation; inline review comments are untested.

Decided: the backend runs the sign-in flow itself, so GitHub tokens never pass through the phone.

Still to test:

5. The size limit of diffs GitHub returns, to set `truncated`.
6. Confirm when the staged commit changes files under `.github/workflows/` (for example after merging upstream). GitHub is likely to refuse this without the `workflows` permission, which we don't request yet.

## 9. Needed in existing code

- `packages/github` needs PR search, PR detail, comments, checks and compare.
