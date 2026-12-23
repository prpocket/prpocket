import { placeOf } from "./about.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { deleteRun, earlierRuns, HISTORY_PAGE, type HistoryStore, listRuns } from "./history.ts";
import { ACTIVE, type RunRow, viewOf } from "./runs.ts";

const id = (n: number) => `${String(n).padStart(8, "0")}-0000-4000-8000-000000000000`;
const NOW = Date.parse("2026-12-22T10:00:00Z");
const at = (hoursAgo: number) => new Date(NOW - hoursAgo * 3_600_000).toISOString();

type Row = RunRow & { user: string };
function row(n: number, change: Partial<Row> = {}): Row {
  return {
    user: "u", id: id(n), prId: id(900), requestKey: id(n), instruction: `Task ${n}`, handle: null, state: "confirmed", stagedSha: "b2", reason: null, note: null,
    mode: "change", follows: null, logUrl: null, about: { kind: "pr", owner: "octocat", repo: "notes-app", number: 12, title: "Fix dates" }, createdAt: at(n), ...change,
  };
}

function setup(rows: Row[]) {
  const of = (user: string) => rows.filter((r) => r.user === user).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const store: HistoryStore = {
    get: async (user, id) => of(user).find((r) => r.id === id) ?? null,
    active: async (user) => of(user).filter((r) => ACTIVE.includes(r.state)),
    ended: async (user, { before, mode, limit }) =>
      of(user).filter((r) => !ACTIVE.includes(r.state) && (!mode || r.mode === mode) && (!before || r.createdAt < before)).slice(0, limit),
    since: async (user, from) => of(user).filter((r) => r.createdAt >= from),
    followers: async (user, id) => of(user).filter((r) => r.follows === id && r.mode === "change"),
    async earlier(user, id, most) {
      const found: Row[] = [];
      let at = of(user).find((r) => r.id === id);
      while (at?.follows && found.length < most && (at = of(user).find((r) => r.id === at!.follows))) found.unshift(at);
      return found;
    },
    async remove(user, id, state) {
      const i = rows.findIndex((r) => r.user === user && r.id === id && r.state === state);
      if (i < 0) return false;
      rows.splice(i, 1);
      for (const r of rows) if (r.follows === id) r.follows = null;
      return true;
    },
  };
  return { rows, store, deps: { store, now: () => NOW } };
}
const ids = (list: { id: string }[] | undefined) => list?.map((r) => Number(r.id.slice(0, 8)));

test("sorts the user's runs into waiting, working and the rest", async () => {
  const { deps } = setup([
    row(1, { state: "running", stagedSha: null }),
    row(2, { state: "staged", note: "SUMMARY: Dates use the local time.\nDONE: a.js" }),
    row(3, { state: "answered", mode: "ask", stagedSha: null, note: "It parses dates." }),
    row(4),
    row(5, { state: "discarded" }),
    row(6, { state: "failed", stagedSha: null, reason: "GitHub never started the run." }),
    row(7, { user: "other", state: "staged" }),
    row(24 * 8),
  ]);
  const found = await listRuns(deps, "u", null, null);
  assert.deepEqual([ids(found.waiting), ids(found.working), ids(found.items), found.next], [[2], [1], [3, 4, 5, 6, 192], undefined]);
  assert.deepEqual(found.week, { changes: 3, pushed: 1, answers: 1 });
  assert.deepEqual([...found.waiting!, ...found.items].map((r) => r.result), ["Dates use the local time.", "It parses dates.", undefined, undefined, "GitHub never started the run.", undefined]);
  assert.deepEqual([found.items[0].about?.title, found.items[0].asked], ["Fix dates", "Task 3"]);
});

test("pages by time and filters only the finished ones", async () => {
  const { deps } = setup(Array.from({ length: HISTORY_PAGE + 5 }, (_, i) => row(i + 1, i % 2 ? { mode: "ask", state: "answered" } : {})));
  const first = await listRuns(deps, "u", null, null);
  assert.equal(first.items.length, HISTORY_PAGE);
  const second = await listRuns(deps, "u", first.next!, null);
  assert.deepEqual([ids(second.items), second.next, second.waiting, second.week], [[31, 32, 33, 34, 35], undefined, undefined, undefined]);
  assert.ok((await listRuns(deps, "u", null, "questions")).items.every((r) => r.mode === "ask"));
  assert.equal((await listRuns(deps, "u", null, "changes")).items.length, 18);
  for (const [before, filter] of [["yesterday", null], ["2026-12-22T10:00:00Z,state.eq.staged", null], [null, "all"], [null, "constructor"]] as const) {
    await assert.rejects(listRuns(deps, "u", before, filter), { code: "invalid_request" });
  }
});

test("long texts are cut, for a list", async () => {
  const { deps } = setup([row(1, { instruction: `${"a".repeat(299)}\u{1F600}` })]);
  assert.equal((await listRuns(deps, "u", null, null)).items[0].asked, "a".repeat(299));
});

test("a follow-up says what it follows", async () => {
  const { deps } = setup([row(1, { follows: id(2) }), row(2)]);
  assert.deepEqual((await listRuns(deps, "u", null, null)).items.map((r) => r.follows), [id(2), undefined]);
});

test("a run from before its pull request was stored with it still says where it ran", () => {
  const handle = { adapter: "x", runId: id(1), head: { owner: "hubot", repo: "notes-app", branch: "fix" }, beforeSha: "a1" };
  const view = (change: Partial<Row>) => viewOf(row(1, { about: null, handle, ...change }));
  assert.deepEqual([view({}).about, view({}).branch], [{ kind: "pr", owner: "hubot", repo: "notes-app" }, "fix"]);
  const issue = view({ handle: { ...handle, issue: "octocat/notes-app#7" } });
  assert.deepEqual([issue.about, issue.issue], [{ kind: "issue", owner: "octocat", repo: "notes-app", number: 7 }, "octocat/notes-app#7"]);
  const read = view({ handle: { ...handle, pull: "octocat/notes-app#8" } });
  assert.deepEqual([read.about?.number, read.branch], [8, undefined]);
  assert.equal(view({ handle: null }).about, undefined);
});

test("only a finished run of the user's own can be deleted", async () => {
  const { rows, store } = setup([row(1), row(2, { state: "staged" }), row(3, { state: "running" }), row(4, { user: "other" }), row(5, { mode: "ask", state: "answered", follows: id(1) })]);
  await assert.rejects(deleteRun(store, "u", id(2)), { code: "run_active", message: /Push or discard/ });
  await assert.rejects(deleteRun(store, "u", id(3)), { code: "run_active", message: /still being worked on/ });
  await assert.rejects(deleteRun(store, "u", id(4)), { code: "not_found" });
  await assert.rejects(deleteRun(store, "u", "1"), { code: "not_found" });
  await deleteRun(store, "u", id(1));
  assert.deepEqual([ids(rows), rows.find((r) => r.id === id(5))?.follows], [[2, 3, 4, 5], null]);
});

test("an earlier change stays while one that builds on it could still be given up", async () => {
  const { rows, store } = setup([row(3, { state: "replaced" }), row(2, { state: "replaced", follows: id(3) }), row(1, { state: "staged", follows: id(2) })]);
  await assert.rejects(deleteRun(store, "u", id(3)), { code: "run_active", message: /later change/ });
  rows.find((r) => r.id === id(1))!.state = "confirmed";
  await deleteRun(store, "u", id(3));
  assert.deepEqual(ids(rows), [2, 1]);
});

test("a run on a Jira ticket says so, also when only its handle is left", () => {
  const handle = { adapter: "claude-workflow", runId: "r", head: { owner: "me", repo: "app", branch: "WEB-12-x" }, beforeSha: "a", mode: "change" as const, issue: "acme/app WEB-12" };
  assert.deepEqual(placeOf({ about: null, handle }), { about: { kind: "issue", owner: "acme", repo: "app", ticket: "WEB-12" }, issue: "acme/app WEB-12", branch: "WEB-12-x" });
  assert.equal(placeOf({ about: { kind: "issue", owner: "acme", repo: "app", number: 7 }, handle: null }).issue, "acme/app#7");
});

test("a chat's earlier messages come in one answer, oldest first, shortened, and only the user's own", async () => {
  const { store } = setup([
    row(1, { follows: id(2), instruction: "Third" }), row(2, { follows: id(3), instruction: "Second", state: "answered", mode: "ask", note: "x".repeat(5_000) }), row(3, { instruction: "First" }),
    row(4, { user: "other", instruction: "Secret" }), row(5, { follows: id(4) }),
  ]);
  const { items } = await earlierRuns(store, "u", id(1));
  assert.deepEqual(items.map((r) => r.asked), ["First", "Second"]);
  assert.equal(items[1].result!.length, 300);
  assert.deepEqual(await earlierRuns(store, "u", id(3)), { items: [] });
  assert.deepEqual(await earlierRuns(store, "u", id(5)), { items: [] });
  await assert.rejects(earlierRuns(store, "u", "nope"), { code: "not_found" });
});
