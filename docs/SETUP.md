# Setup: GitHub App and Supabase

Never paste a secret, password or token into a chat, an issue or a commit.

## 1. Register the GitHub App (about 5 minutes)

Open <https://github.com/organizations/prpocket/settings/apps/new> and fill in:

| Field | Value |
|---|---|
| GitHub App name | `PRPocket` (names are global; if taken, try `PRPocket App`) |
| Homepage URL | `https://github.com/prpocket` |
| Callback URL | leave empty for now |
| Expire user authorization tokens | **on** |
| Request user authorization during installation | off |
| Enable Device Flow | **on** (the check below needs it) |
| Webhook: Active | **off** until the backend exists |

**Repository permissions** (leave everything else as "No access"):

| Permission | Access | Why |
|---|---|---|
| Actions | Read and write | Start the fix workflow |
| Checks | Read | Show CI results |
| Contents | Read and write | Move your PR branch on Confirm |
| Issues | Read and write | Comments |
| Pull requests | Read and write | Read and comment on PRs |
| Secrets | Read | Check a credential is saved (names only) |
| Workflows | Read and write | Add `prpocket-fix.yml` to a fork through a setup pull request |

(Metadata: read is added automatically.) No account or organisation permissions.

**Where can this GitHub App be installed?** Choose **Any account**, or you can't install it on your own fork.

Click **Create GitHub App**. Then:

1. Copy the **Client ID** (it starts with `Iv`). It is not a secret.
2. Don't generate a client secret or private key yet; nothing uses them.
3. Click **Install App**, choose your account, then **Only select repositories** and pick `fork-test`.

## 2. Check the login

In PowerShell, from the project folder:

```powershell
cd packages\github
$env:GITHUB_APP_CLIENT_ID = "<your client id>"
npm run login-check
```

It prints a code. Enter it at <https://github.com/login/device> and approve. It then only reads, and prints PASS or FAIL lines. It never prints the token.

## 3. Create the Supabase project

1. Sign in at <https://supabase.com/dashboard> and choose **New project**.
2. Name `prpocket`, region **Mumbai (ap-south-1)**, plan **Free**.
3. Generate the database password and keep it in a password manager.
4. Note the **project ref** (the part before `.supabase.co`). It is not a secret.

Don't create tables by hand; they will come from `supabase/migrations/`. A free project may be paused after a period without use.

## What to send back

- The Client ID and the output of the login check.
- The Supabase project ref.

## 4. Deploy sign-in

1. GitHub App settings: set **Callback URL** to `https://tgmrmvkmsewhfxnfzqwf.supabase.co/functions/v1/auth-callback` and save.
2. Same page: **Generate a new client secret**. Copy it.
3. Supabase dashboard, **Edge Functions → Secrets**, add:
   - `GITHUB_APP_CLIENT_ID`: the Client ID
   - `GITHUB_APP_CLIENT_SECRET`: the secret you just copied
   - `TOKEN_ENCRYPTION_KEY`: 32 random bytes in base64

   This PowerShell puts a new key on the clipboard without showing it:

   ```powershell
   $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b) | Set-Clipboard
   ```
4. Sign the command-line tool in, then link, migrate and deploy:

```powershell
npx supabase@2 login
npx supabase@2 link --project-ref tgmrmvkmsewhfxnfzqwf
npx supabase@2 db push
npx supabase@2 functions deploy
```

Changing `TOKEN_ENCRYPTION_KEY` later makes stored tokens unreadable, so users must sign in again.

Deployed to the project on 22 Dec 2026, and a real sign-in passed all three checks the same day.

## 5. Check a real sign-in

In Supabase, **Authentication → Sign In / Providers**, turn **Allow new users to sign up** off. Accounts are created by the backend only.

```powershell
cd supabase
$env:SUPABASE_PUBLISHABLE_KEY = "<publishable key from Project Settings, API keys>"
npm run sign-in-check
```
