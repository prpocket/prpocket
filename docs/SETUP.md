# Run your own backend

You only need this to run a separate copy of PRPocket. To work on the app, the [README](../README.md#try-it) is enough.

Never paste a secret, password or token into a chat, an issue or a commit.

You need a GitHub account, a [Supabase](https://supabase.com) account (the free plan is enough to start) and Node.js. Replace `<project-ref>` below with your Supabase project's reference, the part before `.supabase.co`. It is not a secret.

## 1. Create the Supabase project

In the [dashboard](https://supabase.com/dashboard), choose **New project** and a region near your users. Generate the database password and keep it in a password manager. Don't create tables by hand; they come from `supabase/migrations/`. Supabase may pause a free project that isn't used.

Under **Authentication → Sign In / Providers**, turn **Allow new users to sign up** off. Only the backend creates accounts.

## 2. Register a GitHub App

Open <https://github.com/settings/apps/new> (or the same page in an organisation's settings).

| Field | Value |
|---|---|
| Name | Anything free; names are shared by all of GitHub |
| Homepage URL | Your repository or website |
| Callback URL | `https://<project-ref>.supabase.co/functions/v1/auth-callback` |
| Expire user authorization tokens | **On** (sign-in fails without it) |
| Request user authorization during installation | Off |
| Enable Device Flow | Only for the login check in step 6 |
| Webhook: Active | **Off**; nothing receives them yet |
| Where can it be installed? | **Any account**, if other people will use it |

Repository permissions. Leave everything else as "No access":

| Permission | Access | Why |
|---|---|---|
| Actions | Read and write | Start the workflow and follow it, start checks that wait for approval, restart failed ones |
| Checks | Read | Show check results |
| Contents | Read and write | Move your branch when you confirm |
| Issues | Read and write | Answer, close and reopen issues, set labels, assign people |
| Pull requests | Read and write | Read them, open the setup pull request, post reviews and replies, resolve conversations, request reviews, close and reopen |
| Secrets | Read | See which AI has a key saved. GitHub gives names only, never values |
| Workflows | Read and write | Add `prpocket-fix.yml` through a setup pull request |

GitHub adds "Metadata: read" by itself. Create the app, copy the **Client ID** (not a secret), and generate a **client secret**. You don't need a private key.

## 3. Save the secrets

In the Supabase dashboard, under **Edge Functions → Secrets**, add:

- `GITHUB_APP_CLIENT_ID`
- `GITHUB_APP_CLIENT_SECRET`
- `TOKEN_ENCRYPTION_KEY`: 32 random bytes in base64

This copies a new key to the clipboard without showing it:

```powershell
# Windows PowerShell
$b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) | Set-Clipboard
```

```bash
# macOS
openssl rand -base64 32 | tr -d '\n' | pbcopy
```

If you change this key later, stored tokens can't be read and everyone must sign in again.

## 4. Point the code at your project

- `apps/mobile/src/config.ts`: `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (dashboard, **Project Settings → API Keys**). Both are public. Never put a secret key here. Set `SERVER_REGION` to your project's region (**Project Settings → General**): the server then runs next to the database, which makes every page much faster.
- `supabase/config.toml`: `project_id`.
- `packages/agents/src/workflow.ts`: `BACKEND`, only for the shipped template. The workflow your backend adds to a fork has your own address, from which a run fetches the pictures that go along with a task.
- `apps/mobile/src/app/setup/[id].tsx`: the link to `github.com/apps/prpocket`, which should name your GitHub App.

## 5. Deploy

From the repository root:

```bash
npx supabase@2 login
npx supabase@2 link --project-ref <project-ref>
npx supabase@2 db push
npx supabase@2 functions deploy
```

**Notifications** also need a free Expo account. In `apps/mobile`, run `npx eas-cli@latest init` once. It creates a project on expo.dev and writes its id into `app.json`. Until then the switch in Settings is off and says why.

Run the last two again after pulling changes. When a change adds tables or columns, `db push` goes first.

## 6. Check it

**A real sign-in**, against your deployed backend:

```powershell
# Windows PowerShell
cd supabase
$env:SUPABASE_URL = "https://<project-ref>.supabase.co"
$env:SUPABASE_PUBLISHABLE_KEY = "<publishable key>"
npm run sign-in-check
```

It walks you through signing in, then prints PASS lines and never prints a token.

**What a GitHub App token can read** (optional; needs Device Flow). In `packages/github`, set `GITHUB_APP_CLIENT_ID`, `LIVE_UPSTREAM` (a public `owner/repo` whose pull request #1 is yours) and `LIVE_FORK` (your fork of it, with PRPocket set up), then run `npm run login-check`. It only reads.

## Let an AI work in a fork

The app guides you through this: open one of your pull requests and tap **Set up Claude**, or the AI you chose. It covers installing the GitHub App on the fork, merging the workflow file, turning Actions on and saving the AI's key as a secret. Workflow files older than version 11 also need the [Claude GitHub App](https://github.com/apps/claude) on that fork; updating the file on the setup page ends that.
