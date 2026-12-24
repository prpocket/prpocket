import assert from "node:assert/strict";
import { test } from "node:test";
import { addRun, movedOn, type SeenRuns, withRuns } from "./lately.ts";
import { planOf } from "./plan.ts";
import type { PrSummary, RunLine, RunView } from "./types.ts";

const run = (id: string, state: RunView["state"], hour: number, more: Partial<RunView> = {}): RunView => ({ id, prId: "pr", mode: "change", state, instruction: "", createdAt: `2027-01-01T0${hour}:00:00Z`, ...more });
const pr = (activeRun?: RunView): PrSummary => ({ id: "pr", owner: "octocat", repo: "notes-app", number: 12, title: "Dark mode", url: "", badges: ["approved"], updatedAt: "2027-01-01T00:00:00Z", ...(activeRun ? { activeRun } : {}) });
const seen = (...runs: [RunView, number][]): SeenRuns => runs.reduce<SeenRuns>((all, [one, at]) => addRun(all, one, at), new Map());
const row = (before: PrSummary, runs: SeenRuns, asked = 10): string => {
  const { activeRun } = withRuns([before], runs, asked)[0];
  return activeRun ? `${activeRun.id} ${activeRun.state}` : "none";
};

test("a row follows its run: started, ready, then pushed or discarded", () => {
  const staged = run("a", "staged", 1);
  assert.equal(row(pr(), seen([run("a", "queued", 1), 20])), "a queued");
  assert.equal(row(pr(run("a", "running", 1)), seen([staged, 20])), "a staged");
  for (const state of ["confirmed", "discarded", "failed", "replaced"] as const) assert.equal(row(pr(staged), seen([run("a", state, 1), 20])), "none", state);
  // A discarded change is no longer what to start with.
  assert.equal(planOf([pr(staged)]).length, 1);
  assert.equal(planOf(withRuns([pr(staged)], seen([run("a", "discarded", 1), 20]), 10)).length, 0);
});

test("a list that was asked for later knows better, and so does the server about questions and teams", () => {
  const staged = pr(run("a", "staged", 1));
  assert.equal(row(staged, seen([run("a", "discarded", 1), 5])), "a staged");
  assert.equal(row(staged, seen([run("q", "running", 2, { mode: "ask" }), 20])), "a staged");
  assert.equal(row(pr(run("a", "running", 1, { team: "t" })), seen([run("a", "staged", 1, { team: "t" }), 20])), "a running");
  assert.equal(row(staged, seen([run("a", "confirmed", 1, { team: "t" }), 20])), "none");
  assert.equal(row(staged, seen([run("a", "discarded", 1, { prId: "other" }), 20])), "a staged");
});

test("a follow-up takes the place of the change it builds on, and only a push ends both", () => {
  const first = run("a", "staged", 1);
  const next = (state: RunView["state"]) => run("b", state, 2, { replaces: "a" });
  assert.equal(row(pr(first), seen([next("queued"), 20])), "b queued");
  assert.equal(row(pr(first), seen([next("confirmed"), 20])), "none");
  // The first one came back.
  assert.equal(row(pr(first), seen([next("discarded"), 20])), "a staged");
  // Opening an older run changes nothing.
  assert.equal(row(pr(next("running")), seen([first, 20])), "b running");
});

test("the history moves a ready change to what waits, and takes a discarded one out", () => {
  const line = (id: string, state: RunView["state"]): RunLine => ({ id, prId: "pr", mode: "change", state, asked: "", createdAt: "2027-01-01T01:00:00Z" });
  const history = { waiting: [line("a", "staged")], working: [line("b", "running"), line("c", "queued")], items: [line("c", "queued"), line("b", "running"), line("a", "staged")] };
  const runs = seen([run("a", "discarded", 1), 20], [run("b", "staged", 1), 20]);
  const now = movedOn(history, runs, 10);
  assert.deepEqual([now.waiting, now.working].map((list) => list.map((one) => one.id)), [["b"], ["c"]]);
  assert.deepEqual(now.items.map((one) => one.state), ["queued", "staged", "discarded"]);
  assert.deepEqual(movedOn(history, runs, 30), history);
  // A next page has neither.
  assert.deepEqual(Object.keys(movedOn({ items: [] }, runs, 10)), ["items"]);
});

test("a run in the same state is no news, and a late answer never takes it back", () => {
  const runs = seen([run("a", "running", 1), 10]);
  assert.equal(addRun(runs, run("a", "running", 1), 20), runs);
  const after = addRun(runs, run("a", "discarded", 1), 30);
  assert.equal(addRun(after, run("a", "staged", 1), 25), after);
});
