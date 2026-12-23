import assert from "node:assert/strict";
import { test } from "node:test";
import { runStore } from "./runs-store.ts";

/** Answers each query with the next of `answers`, and keeps what was asked. */
function database(...answers: unknown[][]) {
  const asked: string[][] = [];
  const from = (table: string) => {
    const calls = [table];
    asked.push(calls);
    const query: object = new Proxy({}, {
      get: (_, name: string) =>
        name === "then"
          ? (done: (value: unknown) => void) => done({ data: answers.shift() ?? null, error: null })
          : (...args: unknown[]) => (calls.push(`${name} ${JSON.stringify(args)}`), query),
    });
    return query;
  };
  return { asked, store: runStore({ from } as never) };
}

test("a late answer that a run goes on doesn't take back a change that is finished", async () => {
  const { asked, store } = database();
  await store.update("u", "r", { state: "running", stagedSha: null });
  await store.update("u", "r", { state: "staged", stagedSha: "s" });
  await store.update("u", "r", { state: "confirmed" });
  const only = asked.map((calls) => calls.find((c) => c.startsWith("in ")));
  assert.deepEqual(only, [
    'in ["state",["queued","running","unknown"]]',
    'in ["state",["queued","running","unknown","staged"]]',
    'in ["state",["queued","running","unknown","staged"]]',
  ]);
  for (const calls of asked) assert.ok(calls.includes('eq ["user_id","u"]'));
});

test("says which finished changes their team still works on", async () => {
  const row = (id: string, state: string, team_id: string | null) => ({ id, pr_id: id, state, team_id, mode: "change" });
  const { asked, store } = database([row("a", "staged", "t1"), row("b", "staged", "t2"), row("c", "running", "t3"), row("d", "staged", null)], [{ id: "t1" }]);
  const found = await store.activeFor("u", ["a", "b", "c", "d"]);
  assert.deepEqual(found.map((r) => [r.id, r.state, r.teamWorks ?? false]), [["a", "staged", true], ["b", "staged", false], ["c", "running", false], ["d", "staged", false]]);
  assert.equal(asked[1][0], "teams");
  assert.ok(asked[1].includes('eq ["user_id","u"]') && asked[1].includes('in ["id",["t1","t2"]]'));

  const none = database([row("d", "staged", null)]);
  await none.store.activeFor("u", ["d"]);
  assert.equal(none.asked.length, 1, "nobody without a team pays for this");
});
