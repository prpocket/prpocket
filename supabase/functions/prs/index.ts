import { isAgent } from "../../../packages/agents/src/agents.ts";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { AuthError } from "../_shared/auth.ts";
import { ApiError } from "../_shared/errors.ts";
import { branchDeps, requireUser, startGitHub, userGitHub } from "../_shared/context.ts";
import { getPr, listPrs, refresh, route, storedPr, toApiError, type InboxDeps } from "../_shared/inbox.ts";
import { inboxStore } from "../_shared/inbox-store.ts";
import { getCheckup } from "../_shared/checkup.ts";
import { replyToConversation, resolveConversation } from "../_shared/conversations.ts";
import { newsStore } from "../_shared/news-store.ts";
import { mutePr } from "../_shared/notify.ts";
import { publicJira } from "../_shared/jira.ts";
import { prTickets } from "../_shared/tickets.ts";
import { ticketStore } from "../_shared/tickets-store.ts";
import { getFiles, submitReview } from "../_shared/reviews.ts";
import { squash } from "../_shared/one-commit.ts";
import { rerunChecks } from "../_shared/rerun.ts";
import { startRun } from "../_shared/runs.ts";
import { forgetSetups } from "../_shared/setups.ts";
import { setupStore } from "../_shared/setups-store.ts";
import { openSetupPull } from "../_shared/setup-pull.ts";
import { updateBranch } from "../_shared/update-branch.ts";
import { admin, json, serve } from "../_shared/server.ts";
import { watchStore } from "../_shared/watch-store.ts";

serve(async (request) => {
  const db = admin();
  const user = await requireUser(db, request);
  const github = userGitHub(db, user.id);
  const runs = branchDeps(db, github);
  const setups = setupStore(db);
  const agent = new URL(request.url).searchParams.get("agent");
  const inbox: InboxDeps = { store: inboxStore(db), runs: runs.store, setups, news: newsStore(db), now: Date.now, github, ...(isAgent(agent) ? { agent } : {}) };
  const to = route(request.method, request.url);
  if (to.name === "detail" || to.name === "files" || to.name === "checkup" || to.name === "tickets") startGitHub(github);
  try {
    if (to.name === "list") return json(await listPrs(inbox, user, to.cursor, to.role));
    if (to.name === "refresh") return json(await refresh(inbox, user));
    if (to.name === "files") return json(await getFiles(inbox, user, to.id));
    if (to.name === "review") return json(await submitReview(inbox, user, to.id, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "reply") return json(await replyToConversation(inbox.store, github, user, to, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "resolve") return json(await resolveConversation(inbox.store, github, user, to, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "squash") return json(await squash(runs, user.id, to.id, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "rerun") return json(await rerunChecks({ ...runs, github }, user.id, to.id, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "mute") return json(await mutePr(watchStore(db), inbox, user, to.id, (await request.json().catch(() => null)) ?? {}));
    if (to.name === "checkup") return json(await getCheckup(inbox, user, to.id));
    if (to.name === "tickets") return json(await prTickets({ store: ticketStore(db), jira: publicJira(), github }, user, await storedPr(inbox, user, to.id)));
    if (to.name === "setup") return json(await openSetupPull({ pr: runs.anyPr, github, backend: Deno.env.get("SUPABASE_URL") }, user.id, to.id));
    if (to.name === "updateBranch") return json(await updateBranch({ pr: runs.pr, store: runs.store, github }, user.id, to.id));
    if (to.name === "startRun") {
      return json(await startRun(runs, user.id, to.id, (await request.json().catch(() => null)) ?? {}));
    }
    return json(await getPr(inbox, user, to.id));
  } catch (error) {
    if (error instanceof ApiError && error.code === "setup_incomplete") await forgetSetups(setups, user.id);
    // GitHub no longer accepts the token, for instance because the user revoked it.
    if (error instanceof GitHubError && error.status === 401) {
      throw new AuthError("unauthenticated", "sign in with GitHub again");
    }
    throw toApiError(error);
  }
});
