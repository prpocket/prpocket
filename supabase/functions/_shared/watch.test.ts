import { test } from "node:test";
import assert from "node:assert/strict";
import { AuthError } from "./auth.ts";
import type { PrFacts } from "./badges.ts";
import type { InboxDeps, PrRow } from "./inbox.ts";
import { choicesFrom, KINDS } from "./notify.ts";
import { isPushToken, type Notice, prNotices, runNotice, sendNotices } from "./push.ts";
import type { RunView } from "./runs.ts";
import { watch, type WatchDeps } from "./watch.ts";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const calm: PrFacts = { headSha: "a", needsReply: false, approved: false, conflict: false, mergeablePending: false, checks: ["passed"] };
const row = (n: number, facts: Partial<PrFacts> | null = {}, more: Partial<PrRow> = {}): PrRow => ({
  id: `id${n}`, owner: "up", repo: "app", number: n, title: `Title ${n}`, url: "u", role: "author", author: null,
  updatedAt: "2026-12-23T11:00:00Z", facts: facts && { ...calm, ...facts }, factsUpdatedAt: null, checkedAt: null, visitedAt: null, muted: false, unmutedAt: null, ...more,
});
const READ = "2026-12-23T11:55:00Z";
const all = choicesFrom([]);
const kinds = (before: PrRow[], after: PrRow[], read: string | null = READ, choices = all) => prNotices(before, after, read, NOW, choices).map((n) => n.data.kind);

test("only what is new is told, once, and the most urgent of it", () => {
  assert.deepEqual(prNotices([row(1)], [row(1, { needsReply: true, checks: ["failed"] })], READ, NOW, all), [
    { title: "A maintainer is waiting for you", body: "app #1: Title 1", data: { kind: "needs_reply", prId: "id1" } },
  ]);
  assert.deepEqual(kinds([row(1, { needsReply: true })], [row(1, { needsReply: true })]), []);
  assert.deepEqual(kinds([row(1, { needsReply: true })], [row(1, { needsReply: true, conflict: true })]), ["conflict"]);
  assert.deepEqual(kinds([row(1, { conflict: true })], [row(1)]), [], "good news of this kind needs nobody");
  assert.deepEqual(kinds([row(1)], [row(1, { approved: true })]), ["approved"]);
});

test("a PR seen for the first time is news only when it asks for a review", () => {
  const asked = row(2, { reviewRequested: true }, { role: "reviewer" });
  assert.deepEqual(kinds([], [row(1, { checks: ["failed"] }), asked]), ["review_requested"]);
  assert.deepEqual(kinds([], [asked], null), [], "the first look at the list is not news");
  assert.deepEqual(kinds([row(1, null)], [row(1, { conflict: true })]), []);
  assert.deepEqual(kinds([row(2, {}, { role: "reviewer" })], [row(2, { checks: ["failed"] }, { role: "reviewer" })]), [], "someone else's checks");
});

test("what is turned off is not told, and doesn't hide other news", () => {
  const off = (...list: string[]) => choicesFrom(list.map((kind) => ({ kind, enabled: false, enabled_at: null })));
  const news: Record<string, [PrRow, PrRow]> = {
    comments: [row(1), row(1, { needsReply: true })],
    reviews: [row(1, {}, { role: "reviewer" }), row(1, { newCommits: true }, { role: "reviewer" })],
    checks: [row(1), row(1, { checks: ["failed"] })],
    conflicts: [row(1), row(1, { conflict: true })],
    approvals: [row(1), row(1, { approved: true })],
  };
  for (const [kind, [before, after]] of Object.entries(news)) {
    assert.deepEqual(kinds([before], [after], READ, off(kind)), [], kind);
    assert.equal(kinds([before], [after], READ, off(...KINDS.filter((k) => k !== kind))).length, 1, kind);
  }
  assert.deepEqual(kinds([row(1)], [row(1, { needsReply: true, checks: ["failed"] })], READ, off("comments")), ["ci_failing"]);
  assert.deepEqual(kinds([1, 2, 3, 4].map((i) => row(i)), [row(1, { approved: true }), ...[2, 3, 4].map((i) => row(i, { conflict: true }))], READ, off("conflicts")), ["approved"], "only what is wanted is counted");
  assert.deepEqual(kinds([row(1)], [row(1, { conflict: true }, { muted: true })]), []);
});

test("after turning something on, only what is certainly newer is told", () => {
  const since = (kind: string) => choicesFrom([{ kind, enabled: true, enabled_at: "2026-12-23T11:50:00Z" }]);
  const read = (checkedAt: string, facts: Partial<PrFacts> = {}) => [row(1, facts, { checkedAt })];
  const failed = [row(1, { checks: ["failed"] })];
  assert.deepEqual(kinds(read("2026-12-23T11:49:00Z"), failed, READ, since("checks")), [], "it may have failed before");
  assert.deepEqual(kinds(read("2026-12-23T11:51:00Z"), failed, READ, since("checks")), ["ci_failing"]);
  assert.deepEqual(kinds(read("2026-12-23T11:49:00Z"), failed, READ, since("conflicts")), ["ci_failing"], "the others go on as before");
  const back = { unmutedAt: "2026-12-23T11:50:00Z" };
  assert.deepEqual(kinds(read("2026-12-23T11:49:00Z"), [row(1, { conflict: true }, back)]), []);
  assert.deepEqual(kinds(read("2026-12-23T11:51:00Z"), [row(1, { conflict: true }, back)]), ["conflict"]);
  assert.deepEqual(kinds(read("2026-12-23T11:51:00Z", { mergeablePending: true }), [row(1, { conflict: true }, back)]), [], "GitHub was still working it out");
  const asked = [row(2, { reviewRequested: true }, { role: "reviewer" })];
  assert.deepEqual(kinds([], asked, "2026-12-23T11:49:00Z", since("reviews")), []);
  assert.deepEqual(kinds([], asked, "2026-12-23T11:51:00Z", since("reviews")), ["review_requested"]);
});

test("many at once become one", () => {
  const n = [1, 2, 3, 4];
  assert.deepEqual(kinds(n.map((i) => row(i)), n.map((i) => row(i, { conflict: true }))), ["several"]);
});

test("a run is told when it ends, without Claude's words", () => {
  const run = (state: RunView["state"], mode: RunView["mode"] = "change"): RunView => ({ id: "r", prId: "id1", state, mode, instruction: "secret words", reason: "Claude said: more", createdAt: "" });
  assert.equal(runNotice(run("running"), row(1)), null);
  assert.equal(runNotice(run("failed"), row(1))?.title, "Claude made no change");
  assert.equal(runNotice(run("failed", "ask"), null)?.title, "Claude could not answer");
  assert.equal(JSON.stringify(runNotice(run("failed"), row(1))).match(/secret|more/), null);
});

test("sending reports phones that are gone, and never throws", async () => {
  const notice = runNotice({ id: "r", prId: "p", state: "staged", mode: "change", instruction: "", createdAt: "" }, null)!;
  const bodies: { to: string }[][] = [];
  const answer = async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({ data: [{ status: "ok", id: "1" }, { status: "error", details: { error: "DeviceNotRegistered" } }] });
  };
  assert.deepEqual(await sendNotices(answer as typeof fetch, ["a", "b"], [notice]), { sent: 1, gone: ["b"] });
  assert.deepEqual(bodies[0].map((m) => m.to), ["a", "b"]);
  const down = async () => { throw new Error("offline"); };
  assert.deepEqual(await sendNotices(down as typeof fetch, ["a"], [notice]), { sent: 0, gone: [] });
});

test("only Expo's tokens are accepted", () => {
  assert.equal(isPushToken("ExponentPushToken[abcdefghijklmnopqrstuv]"), true);
  for (const bad of ["", null, "https://x.test", "ExponentPushToken[]", "ExponentPushToken[abcdefghijkl]x"]) assert.equal(isPushToken(bad), false);
});

function world(github: () => Promise<unknown>) {
  let rows = [row(1)];
  const sent: Notice[][] = [];
  const forgotten: string[][] = [];
  const queue = [{ id: "u", login: "me" }];
  const state = { now: NOW, synced: "2026-12-23T11:00:00Z" as string | null, searches: 0, advanced: [] as string[] };
  const teams: { user: { id: string; login: string }; id: string }[] = [];
  const moves: Record<string, () => Promise<Awaited<ReturnType<WatchDeps["teams"]["advance"]>>>> = {};
  const store = {
    claimSync: async () => ({ ok: true }), finishSync: async () => {}, getSyncedAt: async () => state.synced,
    listRows: async () => rows.map((r) => ({ ...r })), getRow: async () => rows[0], savePulls: async () => {}, deleteRows: async () => {},
    saveFacts: async (_u: string, id: string, u: object) => void (rows = rows.map((r) => (r.id === id ? { ...r, ...u } : r))),
  };
  const deps: WatchDeps = {
    store: { takeUser: async () => queue.shift() ?? null, tokensOf: async () => ["t"], forget: async (t) => void forgotten.push(t), workingRuns: async () => [], choices: async () => all },
    teams: { take: async () => teams.shift() ?? null, advance: async (_user, id) => { state.advanced.push(id); return (await moves[id]?.()) ?? { team }; } },
    inbox: () => ({ store, github, now: () => state.now }) as unknown as InboxDeps,
    runs: () => { throw new Error("no runs here"); },
    send: async (_tokens, notices) => (sent.push(notices), { gone: [] }),
    now: () => state.now,
  };
  return { deps, sent, forgotten, state, teams, moves, queue };
}
const team = { id: "t1", prId: "id1", about: { kind: "pr" as const, owner: "up", repo: "app", number: 1, title: "Title 1" } };
const github = {
  searchOpenPulls: async () => ({ pulls: [row(1)], complete: true }),
  searchReviewPulls: async () => ({ pulls: [], complete: true }),
  glance: async () => [],
  getPull: async () => ({ open: true, headSha: "a", mergeable: false, title: "Title 1", url: "u", updatedAt: "2026-12-23T11:00:00Z" }),
  listChecks: async () => [{ name: "ci", state: "failed", url: "u" }],
  listIssueComments: async () => [], listReviewComments: async () => [], listReviews: async () => [], listCommits: async () => [],
};

test("a user whose app is closed hears what changed on GitHub", async () => {
  const { deps, sent, forgotten } = world(async () => github);
  await watch(deps);
  assert.deepEqual(sent.map((n) => n.map((x) => x.data.kind)), [["ci_failing"]]);
  assert.deepEqual(forgotten, [[]]);
});

test("teams go on also without notifications, and one that breaks doesn't hold up the others", async () => {
  const { deps, sent, state, teams, moves, queue } = world(async () => github);
  queue.length = 0;
  for (const id of ["a", "b", "c", "d"]) teams.push({ user: { id: `user-${id}`, login: "x" }, id });
  moves.a = async () => { throw new Error("down"); };
  moves.b = async () => ({ team, moved: "team_plan" });
  moves.c = async () => ({ team, moved: "team_done" });
  deps.store.tokensOf = async (user) => (user === "user-b" ? ["t"] : []);
  await watch(deps);
  assert.deepEqual(state.advanced, ["a", "b", "c", "d"]);
  assert.deepEqual(sent, [[{ title: "Your team has a plan for you to read", body: "app #1: Title 1", data: { kind: "team", prId: "id1", teamId: "t1" } }]]);

  const quiet = world(async () => github);
  quiet.queue.length = 0;
  quiet.teams.push({ user: { id: "u", login: "x" }, id: "b" });
  quiet.moves.b = moves.b;
  quiet.deps.store.choices = async () => choicesFrom([{ kind: "claude", enabled: false, enabled_at: null }]);
  await watch(quiet.deps);
  assert.deepEqual([quiet.state.advanced, quiet.sent], [["b"], []]);
});

test("a team's single runs are not told", () => {
  assert.equal(runNotice({ id: "r", prId: "id1", state: "staged", mode: "change", instruction: "", team: "t1", createdAt: "" }, row(1)), null);
});

test("the inbox waits its turn, and is not read before the app read it", async () => {
  for (const synced of ["2026-12-23T11:58:00Z", null]) {
    const { deps, sent, state } = world(async () => { throw new Error("should not ask GitHub"); });
    state.synced = synced;
    await watch(deps);
    assert.deepEqual(sent, []);
  }
});

test("a lost sign-in is told once, and the phone is forgotten", async () => {
  const { deps, sent, forgotten } = world(async () => { throw new AuthError("unauthenticated", "sign in with GitHub again"); });
  await watch(deps);
  assert.deepEqual([sent.map((n) => n[0].data.kind), forgotten], [["signed_out"], [["t"]]]);
});
