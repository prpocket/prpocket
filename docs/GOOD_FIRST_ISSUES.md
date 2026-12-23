# Good first issues

Small, real problems found by reading the code. Each one can be done without a backend of your own. Say in the issue tracker that you are taking one (open an issue for it if there is none), so two people don't do the same work.

[CONTRIBUTING.md](../CONTRIBUTING.md) has the commands for running tests.

## 1. Say "3 months ago", not "90 d ago"

`timeAgo` stops at days, so an old pull request reads "400 d ago".

- **Where:** `timeAgo` in `apps/mobile/src/inbox/logic.ts`; tests in `logic.test.ts` beside it.
- **Done when:** weeks, months and years are used where they fit, with tests at the borders.

## 2. Show comment text cleanly

`plainText` leaves HTML entities behind: `&lt;b&gt;` stays as it is.

- **Where:** `plainText` in `apps/mobile/src/inbox/logic.ts`; tests in `logic.test.ts`.
- **Done when:** entities outside code read normally, with a test. Code must stay as it was written. Decode `&amp;` last, so `&amp;lt;` becomes `&lt;` and not `<`.

## 3. Use a project's `.node-version` file

The workflow uses the project's Node version from `.nvmrc`, but ignores `.node-version`, which does the same job.

- **Where:** `detectTools` and `steps` in `packages/agents/src/workflow.ts`; tests in `workflow.test.ts`.
- **Done when:** either file is used, `.nvmrc` wins if both exist, and there is a test.

## 4. Recognise Gradle projects

A project with `gradlew` is not recognised, so Claude commits without running its tests. Maven already works.

- **Where:** `Tools`, `detectTools` and `steps` in `packages/agents/src/workflow.ts`. Follow what `maven` does.
- **Done when:** a project with `gradlew` and `build.gradle` or `build.gradle.kts` gets a Java step and a test command, with tests.
- **Careful:** the command goes into the list of what Claude may run, so it must be fixed text and never come from the project's files.

## 5. Don't show a stranger's picture for a team

When a team is asked to review, its name goes into the same list as usernames. The app then loads the picture of whichever GitHub user has that name.

- **Where:** `getPull` in `packages/github/src/index.ts` mixes the two, `reviewersFor` in `supabase/functions/_shared/badges.ts` passes them on, and the reviewers list in `apps/mobile/src/app/pr/[id].tsx` draws them.
- **Done when:** a team shows a neutral icon.
- **Note:** this changes an answer in [API.md](API.md), so agree on the shape in the issue first. It is the largest one here.
