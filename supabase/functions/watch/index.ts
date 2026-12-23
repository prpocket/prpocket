import { runDeps, userGitHub } from "../_shared/context.ts";
import { inboxStore } from "../_shared/inbox-store.ts";
import { newsStore } from "../_shared/news-store.ts";
import { sendNotices } from "../_shared/push.ts";
import { admin, json, serve } from "../_shared/server.ts";
import { teamWatch } from "../_shared/team-store.ts";
import { isTimer, watchStore } from "../_shared/watch-store.ts";
import { watch } from "../_shared/watch.ts";

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

// POST /watch, from the database's timer only. It doesn't wait for the answer, so the work goes on after it.
serve(async (request) => {
  const db = admin();
  if (request.method !== "POST" || !(await isTimer(db, request.headers.get("x-watch-key")))) {
    return json({ error: { code: "not_found", message: "no such endpoint" } }, 404);
  }
  const work = watch({
    store: watchStore(db),
    teams: teamWatch(db),
    inbox: (user) => ({ store: inboxStore(db), news: newsStore(db), github: userGitHub(db, user.id), now: Date.now }),
    runs: (user) => runDeps(db, userGitHub(db, user.id)),
    send: (tokens, notices) => sendNotices(fetch, tokens, notices),
    now: Date.now,
  });
  EdgeRuntime.waitUntil(work.catch((error) => console.error(error)));
  return new Response(null, { status: 202 });
});
