# Privacy

*Last updated: 23 December 2026. Written from the code and the database tables in this repository.*

PRPocket has no ads, no analytics and no tracking, and sells nothing. It stores what it needs to show your pull requests and to follow your AI's work on them.

This page covers the backend the PRPocket maintainers run. If someone else runs a copy, ask them.

## What is stored on the backend

| What | Why | How long |
|---|---|---|
| Your GitHub user number and username | To know who you are | Until you delete your account |
| Your GitHub access and refresh tokens, encrypted | To read and act on GitHub for you | Replaced each time they are renewed, until you delete your account. GitHub makes an unused one worthless after about six months |
| For each open pull request in your inbox: repository, number, title, link, last update, latest commit id, its two branches, who opened it if it isn't yours, whether you are its author or a reviewer, whether you muted it and when you last unmuted it, and yes/no facts such as "has a conflict" and the state of its checks, with a few words on why they failed when it wasn't your code | To show the list quickly | Removed when a refresh finds the pull request closed, or when you delete your account |
| The names of the projects you add, and the pull requests you open from them, with the same details as above | To show them again | Until you remove the project; its pull requests go 30 days after you last opened them. All of it when you delete your account |
| For each issue you open from a project: repository, number, title and link, and the branch in your fork once your AI starts on it | To open it again, and to know where the work is | Removed when you stop working on it, or when you delete your account. One you only looked at goes when you open another issue more than 30 days later |
| Which public Jira a project uses | To show its tickets | Until you remove the project |
| Your name and id in a project's public Jira, if you choose one | To find the tickets assigned to you | Until you remove the project or its Jira link |
| For a Jira ticket you open: its key, title and link | To open it again | Like an issue's |
| Which of your forks were ready for which AI when last checked | To open pages without asking GitHub each time | It is used for an hour, and stays until it is checked again or you delete your account |
| When your inbox was last refreshed | To limit how often we ask GitHub | Until you delete your account |
| For each run: the full instruction, the repository, branch and commit ids, the project, number and title of the pull request or issue, which AI and model strength you chose, its state, a link to the log, the AI's report or answer, which earlier run it continues, and the reason if it made no change | To follow the run and show it again | Until you delete the run or your account, even after the pull request closes |
| For a team of AI helpers: your task, the plan, which AI does what, what each one said and the last lines of the test output | So that it can go on by itself, and to show it again | Until you delete the team or your account |
| Your inbox: what kind of news, when, whether you read or cleared it, which AI, and the repository, number and title. Never a comment or an AI's words | To show you what happened | Until 30 days after you read or clear it, 90 days at most, or until you delete your account |
| Pictures you add to a task, and moments of a video | So your AI can see them | Until PRPocket sees the run or the team end, 23 hours at most. Only their number stays with the run |
| If you turn notifications on: an address for your phone, made by Expo, and when we last looked for news for you | To send you notifications | Until you turn them off, sign out with a connection, or delete your account |
| Which kinds of notification you turned off or on again, and when | To send only what you want | Until you delete your account |
| Short-lived sign-in codes | To finish signing in safely | They work for 2 to 10 minutes. Unused ones are removed at a later sign-in |
| Your account and sessions in Supabase's sign-in system, with a made-up email address built from your GitHub user number. Supabase notes the IP address and may note the device type of a session | To keep you signed in | A session is removed when you sign out. The rest goes when you delete your account |

**An instruction can hold other people's words.** If you attach a review comment or a failing check, or let your AI work on an issue, its text becomes part of the instruction and is stored with the run.

**Not stored:** your real email address, your GitHub password, the key for your AI, and the comments, descriptions and code changes the app shows you. Those are read from GitHub each time you open them, and only the text you attach to an instruction, or that the AI repeats in its report or answer, is kept.

The backend also writes short technical logs when something fails. They can name a repository, a branch or a GitHub username, never a token. Supabase keeps those logs, and its own records of requests and sign-ins, for a limited time that depends on its plan.

Your profile page asks GitHub which of your public pull requests were merged in the last 30 days. PRPocket's server doesn't store the answer, and the app keeps it only in memory. The weekly summary leaves your phone only when you share it, to where you choose.

When you open an issue, PRPocket searches GitHub, as you, for a few words of its title in the same project. The result is not stored on our server.

## What is stored on your phone

Your PRPocket session, in the iOS Keychain or Android Keystore. Signing out removes it. On an iPhone it can outlive the app, so sign out before you uninstall.

Which pull requests you put off with "Not now": their ids in PRPocket, until when, and their badges and last update at that moment. They stay on the phone and are deleted with your account.

Your saved replies for reviews. They never leave the phone unless you post one, and they stay there when you sign out, for the next time you sign in with the same account. Delete them where you write a review, or by deleting your account. Your choice of AI, your last choice of model and whether you mostly contribute or maintain are kept the same way.

A short copy of your lists (the first 15 pull requests in each, your projects, the issues you started on, and the projects it suggests), your newest inbox news, a copy of your own public GitHub profile and your GitHub username, in the same protected storage as your session, so the app opens at once. It holds no comments, code or tokens. Signing out or deleting your account removes it; on an iPhone it can outlive the app, like the session. A note that you have seen the welcome stays until you delete your account.

Release notes are read from GitHub when you open them. PRPocket doesn't store or post them.

The app loads profile pictures straight from github.com, so GitHub sees your phone's IP address.

While notifications are on, the backend reads your pull requests from GitHub every few minutes, also when the app is closed.

## Who else handles your data

- **Supabase** hosts the backend and database. ([Privacy policy](https://supabase.com/privacy))
- **GitHub** receives what you do through PRPocket: starting a run, pushing a change, posting, changing or deleting a comment, a review, a reply or an answer, reacting to a comment, editing a title or description, changing labels or a milestone, making a pull request a draft, locking a conversation, assigning someone, asking for a review, closing, reopening or starting checks. It does these as you, where others can see them. The names you search for go to GitHub too. PRPocket stores neither those names nor your comments. ([Privacy statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement))
- **Expo**, and then **Apple** or **Google**, deliver notifications if you turn them on. They receive your phone's address, the pull request's repository, number and title (for an issue, its repository and number), and what happened, such as "A check failed". Never a comment or the AI's words. ([Expo's privacy policy](https://expo.dev/privacy))
- **Atlassian or Apache**: for a project with a public Jira, PRPocket's backend asks that Jira for tickets, without an account. If you said who you are there, it searches for that name.
- **The maker of the AI you choose** receives your instruction, the earlier request and result when you reply, and the project's code when it runs. That is Anthropic for Claude, OpenAI for Codex and Google for Gemini. If you ask about someone else's pull request, that includes its description, commits and code. For an issue or a Jira ticket, it includes its text and the comments you pick. This happens in GitHub Actions in **your own fork**, with **your own** account there. PRPocket's backend never contacts them. With a free Gemini key, Google may use what is sent to improve its products and people may read it; see [its terms](https://ai.google.dev/gemini-api/terms). (Privacy policies: [Anthropic](https://www.anthropic.com/legal/privacy), [OpenAI](https://openai.com/policies/privacy-policy/), [Google](https://policies.google.com/privacy))

**Pictures you add** can be private, such as a chat. They go to PRPocket's backend and from there only to the run they belong to and the maker of your AI, or of each AI in a team. They are never put in the repository, its log or anywhere with a public address. What the AI writes about them can be public. A video stays on your phone; only a few moments of it are sent, as pictures. With a free Gemini key, Google may use them to improve its products. Database backups, if any, expire on their own schedule.

**Profiles** are read from GitHub when you open them and are not stored on the backend.

**In a public fork, a run is public.** Anyone may read its log, which includes your instruction and the AI's report or answer. A reply also repeats the earlier request and result there. Don't write anything private in an instruction.

The maintainers who run the backend can technically reach the stored data. They use it only to run the service and fix problems.

## Delete your data

Delete your account in the app's **Settings**. That removes, at once, your account, tokens, inbox and runs from the database. It can't be undone. You can also delete a single finished run on its page; its log on GitHub stays. Supabase's logs, and backups if there are any, expire on their own schedule.

If you can't use the app, open an issue asking for deletion. Write nothing private in it; your GitHub username is enough to find the account.

Some things are on GitHub, in your name, so only you can remove them:

- PRPocket's permission: [revoke it](https://github.com/settings/apps/authorizations) and [uninstall it](https://github.com/settings/installations).
- In your fork: the file `.github/workflows/prpocket-fix.yml`, the branches starting with `prpocket/`, and the secret with your AI's key. PRPocket deletes a run's branch when you push or discard its change, but not after a failed or abandoned run.
- Commits and reviews you already posted.

## See or correct your data

The inbox and run pages show most of what is stored. For a copy, or to ask a question, open an issue. For anything private, use the private form described in [SECURITY.md](../SECURITY.md).

## Changes

Changes to this page are made in the open, in this repository's history. A change to what is stored must update this page in the same pull request.
