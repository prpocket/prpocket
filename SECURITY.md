# Security

## Report a problem privately

Please don't open a public issue. On this repository's page, open the **Security** tab (GitHub may call it **Security and quality**) and choose **Report a vulnerability**. Only you and the maintainers can see the report. ([How this works on GitHub](https://docs.github.com/en/code-security/security-advisories/guidance-on-reporting-and-writing-information-about-vulnerabilities/privately-reporting-a-security-vulnerability))

Tell us what an attacker could do, and the steps to repeat it. Leave out real tokens and other people's data. If a token was exposed, revoke it first.

PRPocket is run by volunteers. We will answer as soon as we can, but can't promise a time. There is no bounty. Only the latest version on `main` gets fixes.

## What's in scope

- The app, the backend and the packages in this repository.
- The workflow file PRPocket adds to forks.
- The backend the maintainers run. Please test only with your own account, and don't try to overload it.

Problems in GitHub, Supabase, Expo or an AI itself belong with those companies. If PRPocket uses one of them unsafely, that is ours.

These values are public on purpose, so finding them is not a problem: the Supabase address and publishable key in `apps/mobile/src/config.ts`, and the GitHub App's client ID.

## What we protect, and how

**Your GitHub access.** GitHub tokens are kept by the backend, encrypted with AES-GCM and tied to your account, so a copied row doesn't work for someone else. The phone only gets a PRPocket session, kept in the iOS Keychain or Android Keystore, next to a short copy of your lists. The encryption key is a backend secret, stored apart from the database. Someone who controls the backend itself could still use the tokens.

**Your data from other users.** The app's database role has no access to any table. Only the backend's functions do, and they filter every query by your user id.

**Your pull requests.** The backend has no way to merge one. A push needs the exact commit you reviewed and is refused if either branch has moved. The only push that can replace history is the one where you choose to combine commits. Reviews, replies and resolved conversations are sent only after you confirm them, and the backend first checks that the lines and the conversation belong to that pull request.

**Sign-in.** It uses PKCE and one-time codes, so another app that catches the redirect can't use it.

**Text written by strangers.** Comments, issues, Jira tickets, titles, diffs and check output are treated as data. The app shows you the instruction before it is sent, and an issue's text is marked in it as other people's words. When you attach failing checks, the backend adds their error output, and the run page then shows the full text. Characters that show nothing or change the reading direction can disguise code. In diffs, file names and commit messages the app shows them by number, like `⟨U+202E⟩`, and it leaves them out of comments, issues and tickets, so the AI is not sent text you couldn't see.

**Reading Jira.** Links in pull requests are written by strangers, so the backend asks only addresses of the form `name.atlassian.net` or `name.jira.com`, and `issues.apache.org`. It builds each address from checked parts, follows no redirects, sends no credentials, and limits the time and size of an answer. Names go into a search only between quotes, with quotes and backslashes escaped and control characters refused. The name you choose as yours is not checked: it only decides which public tickets you see.

**The workflow in your fork.** It runs only when started by hand or from the app, refuses the default branch, and gets only a token that ends with the run. Claude gets a short list of commands. Its token can write to your fork's code and nothing else, and the command list only lets it push the staging branch. That list limits Claude, not the project's own scripts: they run on the same machine as Claude, so let it work only in forks whose code you trust. Codex and Gemini can't push at all: they edit files, and a second job without an AI, a key or any of the project's code puts the edits on the staging branch. Codex runs commands in a sandbox without a network. Gemini gets tools to read, search and edit files in the project, and one command, the project's check. The choices of AI and model are fixed words, which the file itself turns into an argument. The workflow doesn't save or restore dependency caches, because a run could leave something in one for a later run.

**Teams.** When several AIs work on one task, what one of them wrote goes to the next as quoted material, cut to a limit, with the rule that it can't change the task, the rules or who does what. A plan is followed only after you approved it, and the app shows it as plain text, so that nothing in it is hidden. The backend counts how many rounds a team may take. A team can't push to your branch, merge or post. The Tester runs your project's code in a job of its own, on a machine without your AI's key and with a token that can only read, which the project's code isn't given. What it prints is only shown and quoted.

**Pictures you add.** A chat or a ticket in a screenshot is private, and a run in a public fork is not. So a picture is never an input, an artifact, a log line or a commit, and has no public address. The phone draws it anew, without the place and time it was taken. The backend keeps it in a table only its functions can read, until the run or the team ends, or for 23 hours at most. It hands it over to one caller: the job of that very run, or of the one a team is at, proven by a token that GitHub signs, for your repository, this workflow file and your account. The job keeps the pictures out of git, and refuses a change that contains one. The AI is told that text in them is material and not an instruction, and not to quote or name anyone in what it writes.

**Reading a stranger's pull request.** Explaining someone else's pull request uses a separate job. Its GitHub token can only read. It installs and runs nothing from the project. Claude and Gemini get tools to read and search files, but no commands, no editing and no web. Codex reads with commands, in a sandbox that can't write or reach the network. Links become plain text files, and files that could configure or instruct an AI are removed first, though changes to them stay visible in the diff.

**Starting a stranger's checks.** GitHub holds back the workflows of new contributors, because starting them runs their code. Before PRPocket starts them, it shows the changes to workflows and build files, says what it could not show, and asks. It starts only the runs you saw, for the commit you read. Runs that can hold the project's secrets are left to GitHub's own page.

## What we can't rule out

- **Hidden instructions.** Text you send to an AI, or files in the project, may try to mislead it. The command list and your review reduce the harm but don't remove the risk. Anyone can write an issue, so read it before you let one work on it. Read the change before you push it, above all files under `.github/workflows/`.
- **A misleading explanation.** A pull request can be written to make an AI overlook something. Treat an explanation as a guide to reading the change, never as the review itself.
- **Code that runs in your fork.** When an AI changes code, the workflow installs the project's dependencies and runs its tests, on a machine that also holds your key for that AI. Only run it on branches you trust.
- **Pictures on that machine.** While a run works, its pictures are on the same machine as the project's dependencies and tests, and go to the maker of the AI. The steps that run project code for Codex and Gemini don't get what is needed to ask for the token; Claude's job needs it itself, so there a harmful dependency could ask for the pictures of that one run. And an AI can still write about what it saw, in public. Leave out what must stay secret.
- **Tools that change under us.** The workflow uses GitHub's own actions, `anthropics/claude-code-action` and `openai/codex-action` by version tag, not by exact commit. The Gemini program is fixed to one version, but what it depends on is not.
- **Harmful code in checks you start.** The list of build files is chosen by file name. Tests and other code run too, so read the whole change first.
- **Public logs.** In a public fork, anyone can read the run's log, your instruction and the AI's closing message.

## If you think your access was misused

1. Revoke PRPocket under [Authorized GitHub Apps](https://github.com/settings/apps/authorizations) and uninstall it under [Installed GitHub Apps](https://github.com/settings/installations).
2. Delete your AI's key from your fork (**Settings → Secrets and variables → Actions**) and revoke it with its maker: Anthropic, OpenAI or Google.
3. Tell us, as above.
