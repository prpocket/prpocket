import { isAgent } from "../../../packages/agents/src/agents.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "../_shared/auth.ts";
import { ApiError } from "../_shared/errors.ts";
import { requireUser, runDeps, startGitHub, userGitHub } from "../_shared/context.ts";
import { toApiError } from "../_shared/inbox.ts";
import { forgetIssue, getIssue, type IssueDeps, issueRoute, similarIssues, storedWork } from "../_shared/issues.ts";
import { issueStore } from "../_shared/issues-store.ts";
import { publicJira } from "../_shared/jira.ts";
import { draftPull } from "../_shared/pull-draft.ts";
import { startIssueRun } from "../_shared/runs.ts";
import { forgetSetups } from "../_shared/setups.ts";
import { setupStore } from "../_shared/setups-store.ts";
import { openSetupPull } from "../_shared/setup-pull.ts";
import { answerIssue, closeIssue } from "../_shared/triage.ts";
import { admin, json, serve } from "../_shared/server.ts";

serve(async (request) => {
  const db = admin();
  const user = await requireUser(db, request);
  const github = userGitHub(db, user.id);
  const store = issueStore(db);
  const runs = runDeps(db, github);
  const setups = setupStore(db);
  const agent = new URL(request.url).searchParams.get("agent");
  const deps: IssueDeps = { store, runs: runs.store, github, jira: publicJira(), setups, ...(isAgent(agent) ? { agent } : {}) };
  const to = issueRoute(request.method, request.url);
  if (to.name === "detail") startGitHub(github);
  try {
    if (to.name === "detail") return json(await getIssue(deps, user, to.id));
    if (to.name === "pull") return json(await draftPull(deps, user, to.id));
    if (to.name === "similar") return json(await similarIssues({ store, github }, user, to.id));
    if (to.name === "startRun") return json(await startIssueRun(runs, store, user.id, to.id, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "setup") {
      // Claude works in the user's own copy, as it does when they read someone else's pull request.
      const issue = await storedWork(store, user.id, to.id);
      return json(await openSetupPull({ pr: async () => ({ owner: issue.owner, repo: issue.repo, number: issue.number ?? 0, role: "reviewer" }), github, backend: Deno.env.get("SUPABASE_URL") }, user.id, to.id));
    }
    if (to.name === "answer") return json(await answerIssue({ issues: store, github }, user, to.id, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "close") {
      await closeIssue({ issues: store, github }, user, to.id, (await request.json().catch(() => null)) ?? {});
      return new Response(null, { status: 204 });
    }
    await forgetIssue(deps, user, to.id);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof ApiError && error.code === "setup_incomplete") await forgetSetups(setups, user.id);
    if (error instanceof GitHubError && error.status === 401) {
      throw new AuthError("unauthenticated", "sign in with GitHub again");
    }
    throw toApiError(error);
  }
});
