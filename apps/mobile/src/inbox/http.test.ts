import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError, httpPrSource, timingLine } from "./http.ts";

function source(respond: () => Response, token: string | null = "t") {
  const calls: { url: string; init?: RequestInit }[] = [];
  const prs = httpPrSource({
    supabaseUrl: "https://x.test",
    getToken: async () => token,
    fetch: (async (url: unknown, init?: RequestInit) => {
      calls.push({ url: String(url), init });
      return respond();
    }) as typeof fetch,
  });
  return { prs, calls };
}
const fail = (status: number, code: string, headers?: Record<string, string>) => () =>
  Response.json({ error: { code, message: "why" } }, { status, headers });

test("lists with the session and an encoded cursor", async () => {
  const { prs, calls } = source(() => Response.json({ items: [], syncedAt: "2026-12-22T00:00:00Z" }));
  await prs.list("a b&c");
  assert.equal(calls[0].url, "https://x.test/functions/v1/prs?cursor=a%20b%26c");
  assert.equal(calls[0].init?.method, "GET");
  assert.deepEqual(calls[0].init?.headers, { Authorization: "Bearer t" });
});

test("asks for the push that runs checks again only when told to", async () => {
  const { prs, calls } = source(() => Response.json({ started: false, headSha: "a" }));
  assert.deepEqual(await prs.rerunChecks("p", "a"), { started: false, headSha: "a" });
  await prs.rerunChecks("p", "a", true);
  assert.deepEqual(calls.map((c) => [c.url, c.init?.body]), [["https://x.test/functions/v1/prs/p/rerun", '{"headSha":"a"}'], ["https://x.test/functions/v1/prs/p/rerun", '{"headSha":"a","push":true}']]);
  await assert.rejects(source(() => Response.json({})).prs.rerunChecks("p", "a"), /unexpected/);
});

test("a picture is sent on its own, and a run only names it", async () => {
  const { prs, calls } = source(() => Response.json({ id: "r1", state: "queued" }));
  assert.equal((await prs.addReference("/9j/", true)).id, "r1");
  await prs.addReference("/9j/", false);
  await prs.startRun("p", "Fix it", "k", { references: ["r1"] });
  assert.deepEqual(calls.map((c) => [c.url.split("/v1")[1], c.init?.body]), [
    ["/references", '{"data":"/9j/","frame":true}'],
    ["/references", '{"data":"/9j/"}'],
    ["/prs/p/runs", '{"instruction":"Fix it","requestKey":"k","references":["r1"]}'],
  ]);
  await assert.rejects(source(fail(404, "NOT_FOUND")).prs.addReference("/9j/", false), /can't take pictures yet/);
});

test("a team is started, moved on and forgotten, and an older backend simply has none", async () => {
  const view = { id: "t 1", tasks: [] };
  const { prs, calls } = source(() => Response.json(view));
  await prs.startTeam({ issueId: "i", instruction: "Solve it", requestKey: "k", helpers: { planner: null, coder: "codex", reviewer: "claude" } });
  await prs.getTeam("t 1");
  await prs.approveTeam("t", "Do less");
  await prs.approveTeam("t");
  await prs.stopTeam("t");
  await prs.retryTeam("t");
  await prs.deleteTeam("t");
  assert.deepEqual(calls.map((c) => [c.init?.method, c.url.split("/v1")[1], c.init?.body]), [
    ["POST", "/teams", '{"issueId":"i","instruction":"Solve it","requestKey":"k","helpers":{"planner":null,"coder":"codex","reviewer":"claude"}}'],
    ["GET", "/teams/t%201", undefined],
    ["POST", "/teams/t/approve", '{"plan":"Do less"}'],
    ["POST", "/teams/t/approve", "{}"],
    ["POST", "/teams/t/stop", undefined],
    ["POST", "/teams/t/again", undefined],
    ["DELETE", "/teams/t", undefined],
  ]);
  await assert.rejects(prs.listTeams(), /unexpected/);
  assert.deepEqual(await source(fail(404, "NOT_FOUND")).prs.listTeams(), []);
  await assert.rejects(source(fail(500, "internal")).prs.listTeams(), /why/);
});

test("asks for the server next to the database, and says how long it took", async () => {
  const lines: string[] = [];
  let sent: unknown;
  const prs = httpPrSource({
    supabaseUrl: "https://x.test",
    region: "eu-west-1",
    getToken: async () => "t",
    onAnswer: (line) => lines.push(line),
    fetch: (async (_: unknown, init?: RequestInit) => ((sent = init?.headers), Response.json({ items: [], syncedAt: "" }))) as unknown as typeof fetch,
  });
  await prs.list();
  assert.deepEqual(sent, { Authorization: "Bearer t", "x-region": "eu-west-1" });
  assert.match(lines[0], /^GET \/prs: \d+ ms$/);
  const headers = new Headers({ "Server-Timing": "start;dur=1, user;dur=60, total;dur=420", "x-sb-edge-region": "eu-west-1" });
  assert.equal(timingLine("GET", "/prs", 640.4, headers), "GET /prs: 640 ms, of which the server 420 ms (eu-west-1; knew who after 60 ms; had to start first)");
});

test("says when something is written, before and after, and not when something is read", async () => {
  const seen: string[] = [];
  let answer = () => Response.json({ items: [], syncedAt: "" });
  const prs = httpPrSource({
    supabaseUrl: "https://x.test",
    getToken: async () => "t",
    onWrite: (path) => seen.push(path),
    fetch: (async () => (seen.push("sent"), answer())) as unknown as typeof fetch,
  });
  await prs.list();
  assert.deepEqual(seen.splice(0), ["sent"]);
  answer = () => {
    throw new TypeError("offline");
  };
  // It may have arrived all the same.
  await assert.rejects(prs.closeIssue("i", "completed"), { code: "network" });
  assert.deepEqual(seen, ["/issues/i/close", "sent", "/issues/i/close"]);
});

test("turns API errors into ApiError", async () => {
  await assert.rejects(source(fail(401, "unauthenticated")).prs.list(), { code: "unauthenticated", status: 401, message: "why" });
  await assert.rejects(source(fail(429, "rate_limited", { "Retry-After": "30" })).prs.list(), /30 seconds/);
  await assert.rejects(source(() => new Response("<html>", { status: 404 })).prs.list(), { status: 404 });
  await assert.rejects(source(() => Response.json({})).prs.list(), /unexpected/);
});

test("release notes are read, and an older backend says calmly that it has none", async () => {
  const notes = { owner: "octocat", repo: "notes-app", since: "2026-12-10T09:00:00Z", total: 0, groups: [], thanks: [], markdown: "" };
  const { prs, calls } = source(() => Response.json(notes));
  assert.deepEqual(await prs.getReleaseNotes(notes), notes);
  assert.equal(calls[0].url, "https://x.test/functions/v1/projects/octocat/notes-app/changes");
  await assert.rejects(source(() => Response.json({ error: { code: "not_found", message: "no such endpoint" } }, { status: 404 })).prs.getReleaseNotes(notes), /aren't available yet/);
  await assert.rejects(source(fail(404, "not_found")).prs.getReleaseNotes(notes), { message: "why" });
  await assert.rejects(source(() => Response.json({})).prs.getReleaseNotes(notes), /unexpected/);
});

test("does not call the server without a session", async () => {
  const { prs, calls } = source(() => Response.json({}), null);
  await assert.rejects(prs.list(), ApiError);
  assert.equal(calls.length, 0);
});

test("refresh posts, and tolerates the once-a-minute limit only", async () => {
  const limited = source(fail(429, "rate_limited"));
  await limited.prs.refresh();
  assert.equal(limited.calls[0].url, "https://x.test/functions/v1/prs/refresh");
  assert.equal(limited.calls[0].init?.method, "POST");
  await assert.rejects(source(fail(502, "github_error")).prs.refresh(), { code: "github_error" });
});

test("line comments are only sent when there are any, and a conversation's id is encoded", async () => {
  const { prs, calls } = source(() => Response.json({ url: "https://github.com/octocat/notes-app/pull/7" }));
  await prs.submitReview("p1", "approve", "", "sha");
  const comments = [{ path: "a.ts", line: 4, side: "RIGHT" as const, body: "Why?" }];
  await prs.submitReview("p1", "comment", "", "sha", comments);
  await prs.replyTo("p1", "T=1", "Done");
  await prs.setResolved("p1", "T=1", true);
  assert.deepEqual(calls.map((c) => JSON.parse(String(c.init?.body))), [
    { event: "approve", body: "", headSha: "sha" }, { event: "comment", body: "", headSha: "sha", comments }, { body: "Done" }, { resolved: true },
  ]);
  assert.match(calls[2].url, /\/prs\/p1\/conversations\/T%3D1\/reply$/);
  assert.match(calls[3].url, /\/prs\/p1\/conversations\/T%3D1\/resolve$/);
});

test("reports a network failure", async () => {
  const { prs } = source(() => {
    throw new TypeError("offline");
  });
  await assert.rejects(prs.list(), { code: "network" });
});

test("a lost answer never waits forever, and a push gets longer than a read", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const prs = httpPrSource({
    supabaseUrl: "https://x.test",
    getToken: async () => "t",
    fetch: ((_: unknown, init?: RequestInit) => new Promise((_done, fail) => init?.signal?.addEventListener("abort", () => fail(new Error("aborted"))))) as typeof fetch,
  });
  const ended: string[] = [];
  const watch = (name: string, work: Promise<unknown>) => void work.catch((e: Error) => ended.push(`${name}: ${e.message}`));
  const settle = () => new Promise((done) => setImmediate(done));
  watch("read", prs.list());
  watch("push", prs.confirmRun("r1", "b2"));
  await settle();
  t.mock.timers.tick(60_000);
  await settle();
  assert.deepEqual(ended, ["read: PRPocket took too long to answer. Try again."]);
  t.mock.timers.tick(120_000);
  await settle();
  assert.match(ended[1] ?? "", /^push: PRPocket did not answer\. Check what happened/);
});

test("reads the history page by page, and deletes from it", async () => {
  const { prs, calls } = source(() => Response.json({ items: [] }));
  await prs.listRuns({});
  await prs.listRuns({ before: "2026-12-22T10:00:00.000Z", filter: "questions" });
  await prs.deleteRun("r1");
  assert.deepEqual(await prs.getEarlier("r1"), []);
  assert.deepEqual(calls.map((c) => [c.init?.method, c.url.split("/v1")[1]]), [["GET", "/runs"], ["GET", "/runs?before=2026-12-22T10%3A00%3A00.000Z&filter=questions"], ["DELETE", "/runs/r1"], ["GET", "/runs/r1/earlier"]]);
  await assert.rejects(source(() => Response.json({})).prs.listRuns({}), /unexpected/);
});

test("reads and marks the inbox, never with a method that an older backend takes for deleting the account", async () => {
  const { prs, calls } = source(() => Response.json({ items: [], unread: 0 }));
  assert.deepEqual(await prs.listNews({ before: "a=", unread: true }), { items: [], unread: 0 });
  await prs.markNews({ ids: ["n1"], as: "done" });
  assert.deepEqual(calls.map((c) => [c.init?.method, c.url.split("/v1")[1]]), [["GET", "/me/news?before=a%3D&filter=unread"], ["PUT", "/me/news"]]);
  await assert.rejects(source(() => Response.json({ login: "octocat", installations: [] })).prs.listNews({}), /doesn't keep an inbox yet/);
});

test("reads and saves what to be notified about, and notices a backend without choices", async () => {
  const kinds = { checks: false };
  const { prs, calls } = source(() => Response.json({ kinds, muted: true }));
  assert.deepEqual(await prs.getChoices(), kinds);
  await prs.setChoice("checks", false);
  await prs.setMuted("a/b", true);
  assert.deepEqual(calls.map((c) => [c.init?.method, c.url.split("/v1")[1], c.init?.body]), [
    ["GET", "/me/notifications", undefined], ["PUT", "/me/notifications", '{"kind":"checks","on":false}'], ["PUT", "/prs/a%2Fb/mute", '{"muted":true}'],
  ]);
  await assert.rejects(prs.setChoice("checks", true), /unexpected/);
  assert.equal(await source(() => Response.json({ login: "octocat", installations: [] })).prs.getChoices(), null);
});

test("reads the user's own profile and anyone's, and says so when the backend has none", async () => {
  const { prs, calls } = source(() => Response.json({ login: "octocat", isYou: true, pinned: [], recent: [], surprise: 1 }));
  assert.deepEqual(await prs.getProfile(), { login: "octocat", isYou: true, pinnedByStars: false, pinned: [], recent: [] });
  await prs.getProfile("a/b");
  assert.deepEqual(calls.map((c) => c.url.split("/v1")[1]), ["/me/profile", "/me/people/a%2Fb"]);
  await assert.rejects(source(() => Response.json({ login: "octocat", installations: [] })).prs.getProfile(), /can't show profiles yet/);
});

test("reads what was merged lately, and nothing from a backend without it", async () => {
  const { prs, calls } = source(() => Response.json({ pulls: [], total: 0 }));
  assert.deepEqual(await prs.listMerged(), { pulls: [], total: 0 });
  assert.equal(calls[0].url.split("/v1")[1], "/me/merged");
  assert.equal(await source(() => Response.json({ login: "octocat", installations: [] })).prs.listMerged(), null);
});

test("starts and confirms runs with a JSON body", async () => {
  const view = { id: "r1", state: "queued", instruction: "fix", createdAt: "2026-12-22T00:00:00Z" };
  const { prs, calls } = source(() => Response.json(view));
  await prs.startRun("p1", "fix", "key", { mode: "ask", model: "faster", follows: "r0" });
  assert.equal(calls[0].url, "https://x.test/functions/v1/prs/p1/runs");
  assert.deepEqual(JSON.parse(String(calls[0].init?.body)), { instruction: "fix", requestKey: "key", mode: "ask", model: "faster", follows: "r0" });
  await prs.confirmRun("r1", "abc");
  assert.equal(calls[1].url, "https://x.test/functions/v1/runs/r1/confirm");
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), { stagedSha: "abc" });
  await assert.rejects(source(fail(409, "run_active")).prs.startRun("p", "x", "k"), { code: "run_active" });
  await assert.rejects(source(() => Response.json({})).prs.getDiff("r1"), /unexpected/);
});
