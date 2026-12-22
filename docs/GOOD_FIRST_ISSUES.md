# Good first issues

Small, real problems found by reading the code. Each one can be done without a backend of your own. Say in the issue tracker that you are taking one (open an issue for it if there is none), so two people don't do the same work.

[CONTRIBUTING.md](../CONTRIBUTING.md) has the commands for running tests.

## 1. Let sample mode skip sign-in

With `EXPO_PUBLIC_DATA_SOURCE=sample` the app still opens on the sign-in screen, so a newcomer needs the real backend to see made-up data.

- **Where:** `Screens` in `apps/mobile/src/app/_layout.tsx` picks the screens by `session`. `USE_SAMPLE_DATA` is in `apps/mobile/src/config.ts`.
- **Done when:** sample mode opens the inbox without a session, normal mode still asks for sign-in, and the note under "Try it" in the README is updated.

## 2. Give the sample pull requests a detail page

Sample pull requests can't be opened, so most screens can't be seen without real data.

- **Where:** `apps/mobile/src/inbox/sample.ts` throws "have no details" for everything but the list. `openable` in `apps/mobile/src/app/index.tsx` turns tapping off.
- **Done when:** at least one sample pull request opens, with a description, comments and checks. Use made-up names only.
- **Hint:** `PrDetail` in `apps/mobile/src/inbox/types.ts` is the shape to fill in.

## 3. Say "3 months ago", not "90 d ago"

`timeAgo` stops at days, so an old pull request reads "400 d ago".

- **Where:** `timeAgo` in `apps/mobile/src/inbox/logic.ts`; tests in `logic.test.ts` beside it.
- **Done when:** weeks, months and years are used where they fit, with tests at the borders.

## 4. Show comment text cleanly

`plainText` leaves two things behind: HTML entities (`&lt;b&gt;` stays as it is), and part of a code block's language when it has a symbol (a block marked `c++` starts with `++`).

- **Where:** `plainText` in `apps/mobile/src/inbox/logic.ts`; tests in `logic.test.ts`.
- **Done when:** both read normally, with a test for each. Decode `&amp;` last, so `&amp;lt;` becomes `&lt;` and not `<`.

## 5. Add "Try again" to the setup page

If the setup page can't load, it shows the error and nothing to tap. Its loading spinner also has no label for screen readers.

- **Where:** the `if (!pr)` part of `apps/mobile/src/app/setup/[id].tsx`. `apps/mobile/src/app/pr/[id].tsx` already does both.
- **Done when:** the error has a "Try again" button that clears it and loads again, and the spinner has an `accessibilityLabel`.

## 6. Use a project's `.node-version` file

The workflow uses the project's Node version from `.nvmrc`, but ignores `.node-version`, which does the same job.

- **Where:** `detectTools` and `steps` in `packages/agents/src/workflow.ts`; tests in `workflow.test.ts`.
- **Done when:** either file is used, `.nvmrc` wins if both exist, and there is a test.

## 7. Recognise Gradle projects

A project with `gradlew` is not recognised, so Claude commits without running its tests. Maven already works.

- **Where:** `Tools`, `detectTools` and `steps` in `packages/agents/src/workflow.ts`. Follow what `maven` does.
- **Done when:** a project with `gradlew` and `build.gradle` or `build.gradle.kts` gets a Java step and a test command, with tests.
- **Careful:** the command goes into the list of what Claude may run, so it must be fixed text and never come from the project's files.

## 8. Don't show a stranger's picture for a team

When a team is asked to review, its name goes into the same list as usernames. The app then loads the picture of whichever GitHub user has that name.

- **Where:** `getPull` in `packages/github/src/index.ts` mixes the two, `reviewersFor` in `supabase/functions/_shared/badges.ts` passes them on, and the reviewers list in `apps/mobile/src/app/pr/[id].tsx` draws them.
- **Done when:** a team shows a neutral icon.
- **Note:** this changes an answer in [API.md](API.md), so agree on the shape in the issue first. It is the largest one here.
