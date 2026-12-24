# Plan

Where PRPocket is and where it is going. Last updated 23 December 2026.

## Why it exists

People now open pull requests with the help of AI agents, but following them up from a phone is awkward. Most apps are built around an agent's session. PRPocket is built around the **pull request**: what does it need, and what can I do about it now?

Decisions that hold:

- Free and open source (MIT), with no paid tier.
- For contributors and maintainers, in one app.
- The user chooses the AI: Claude, Codex or Gemini, behind the same interface.
- It runs in the contributor's own fork with their own key. PRPocket doesn't handle that key.
- The app never merges, and every push to a pull request is confirmed.

## Done

- Sign-in with GitHub, with encrypted tokens that stay on the backend.
- The inbox: open public pull requests with badges, grouped by who has to act.
- The pull request page: description, reviewers, comments, checks.
- Guided fork setup, with a workflow fitted to npm, pnpm, yarn or Maven projects.
- Ask Claude: attach comments, failing checks (with their error output) or a conflict; follow the run; read the change; push or discard.
- Pushing Claude's work as the user's own commit, and showing only the files a merge decided on.
- Updating a branch that is behind.
- Used on an iPhone in Expo Go on 22 December 2026.

## This wave

Agreed in [API.md](API.md), being built in parallel. Move a line to "Done" once it is merged and has been tried on a phone.

- "To review" tab, with approve, request changes and comment.
- Conversations with their resolved state, and sending several to Claude.
- A checkup of what the project expects, by rules rather than AI.
- One commit per pull request, when the user chooses it.
- Settings, with account deletion.
- Claude's report, questions that change nothing, and follow-ups. Not yet run on GitHub from the app.
- For maintainers: Claude explains someone else's pull request before you review it, reading only. It worked on a small test pull request on GitHub on 23 December 2026, started without the app. Not yet tried from a phone or on a large pull request.
- The Projects tab for maintainers: everything open in a project, by whose turn it is. Saved replies for reviews.
- Solving an issue: Claude works on a new branch in your fork, and you open the pull request on GitHub. It worked on a small test issue on GitHub on 23 December 2026, started without the app: solved in 59 seconds and pushed to the branch. Not yet tried from a phone or on a large project.
- For maintainers: answering and closing issues, and labels. Not yet tried on GitHub.
- For maintainers: a Manage sheet, waiting checks, and search on the board. Not yet tried on GitHub.
- History of Claude's work: built, not yet tested on a phone.
- Line comments, suggestions, replies and resolving: built, to be tested on a real project.
- Teams of AI helpers on one task: built, needs a real run in a test fork.
- Assigned issues and public Jira tickets in one list. Not yet tried on a phone.
- Workflow 9: screenshots and screen recordings as part of a task, and starting from a pasted link to a ticket or issue. Not yet tried in a real run or on a phone.
- One app with two modes, contributing and maintaining, instead of two apps. Settings moved behind the gear in Profile. Not yet tried on a phone.
- The inbox: built from what PRPocket follows, because GitHub doesn't let apps like this one read its own notifications. Not yet tried on a phone.
- Profiles: not yet tried with a real sign-in.
- Workflow 8: the choice between Claude, Codex and Gemini. The workflow's own steps and Gemini's limits were tested on a computer. Neither Codex nor Gemini has had a real run on GitHub yet.
- Workflow 7: model choice, second opinion, retry with a stronger model.
- Public Jira tickets: read, and solve with Claude.
- Instant opening, offline reading and a first-run welcome are built; still to test on real phones.
- The glass look: built, seen only in a browser so far. The screens were also reviewed against the library source; a real iPhone check is still open.
- Two tries at one task, compared side by side. It worked on a small test issue on GitHub on 23 December 2026, started without the app. Not yet tried on a phone.
- A bug hunt through the whole backend is done, with public projects read for real. Managing pull requests and updating the Claude workflow still need a try on GitHub.
- A demo with made-up data, from the sign-in screen: built, not yet tried on a phone.
- Notification choices per kind and muting a pull request: built, not yet tried on a phone.
- Writing the pull request's title and description: Claude's draft worked on a small test issue on GitHub on 23 December 2026, started without the app. Not yet tried on a phone.
- Audit done: lost answers, two phones at once, parallel token refresh, hidden characters. Open: atomic branch deletion, renamed projects and forks, a notice when comments are cut.
- Project documents, issue templates and automatic checks (CI).

## Next

1. **Notifications for real changes.** The first one arrived on an iPhone in Expo Go on 23 December 2026. One for a finished run or a changed pull request has not been seen yet. Expo Go on Android can't show them.
2. **For maintainers:** ask maintainers what they miss most, then build that.
3. **Comparing agents.** The same task given to two different AIs, and the two changes side by side. Both parts exist: the choice of AI, and two tries at one task.
4. **Store builds.** Test builds first (TestFlight and Google Play testing), then the stores. Needs a [privacy page](PRIVACY.md) at a public address, a contact address, a demo account for reviewers, screenshots, and testing on a real Android phone.

Idea without a date: check each requested change against Claude's new commits.

## What early tests taught us

Tried on small test repositories in December 2026:

- Claude can fix a failing test and resolve a merge conflict from a fork, using a workflow that exists only in the fork.
- A run can report success without pushing anything, so only a new commit counts.
- When a bot pushes to a pull request, the project's checks wait for approval. When the user pushes, they run. This is why Claude works on a staging branch.
- The checkout step needs `persist-credentials: false`, or its read-only token replaces Claude's and the push is refused.
- Other bots comment too. They don't count as a person waiting.

## Not proven yet

- Projects with branch protection rules, and first-time contributors whose own pushes need approval.
- Large or difficult fixes.
- Diffs near GitHub's size limits.
- Android devices.
- A change by Gemini, two AIs on one task, a team, and a Maven project.

## Risks

- **Hidden instructions** in comments or code. See [SECURITY.md](../SECURITY.md).
- **Setup is long.** A fork needs five steps before an AI can run. Every step we remove helps.
- **Rate limits.** GitHub limits requests per user, so background checking must be sparing.
- **Terms.** The rules of GitHub and the AI makers for tokens can change. Check them before building on them.
