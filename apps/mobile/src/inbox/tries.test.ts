import assert from "node:assert/strict";
import { test } from "node:test";

import { canCompare, facts, inOrder, onlyIn, otherLine, sameChange, type Try } from "./tries.ts";
import type { RunView } from "./types.ts";

const run = (more: Partial<RunView>): RunView => ({ id: "a", state: "staged", mode: "change", instruction: "x", createdAt: "2026-12-23T10:00:00Z", ...more });
const attempt = (paths: string[], more: Partial<RunView> = {}, truncated = false): Try => ({
  run: run(more),
  diff: { stagedSha: "s", compareUrl: "u", truncated, files: paths.map((path) => ({ path, additions: 2, deletions: 1, patch: "+x" })) },
});
const report = { summary: "", items: [{ status: "done" as const, text: "a" }, { status: "partly" as const, text: "b" }], tests: { result: "passed" as const }, unsure: ["look"] };

test("the table says what differs", () => {
  const rows = facts(attempt(["a.ts"], { report }), attempt(["a.ts", "b.ts"], { model: "stronger" }));
  assert.deepEqual(rows.map((r) => r.values), [["Automatic", "Stronger"], ["1 of 2", "Not said"], ["passed", "Not said"], ["1", "0"], ["1 file", "2 files"], ["+2 −1", "+4 −2"]]);
  assert.ok(facts(attempt(["a.ts"]), attempt(["a.ts"])).every((r) => r.same));
  assert.equal(facts(attempt(["a.ts"], {}, true), attempt([]))[4].values[0], "1 file or more");
});

test("files that only one touches are named, unless a list is cut short", () => {
  assert.deepEqual(onlyIn(attempt(["a", "b"]), attempt(["b", "c"])), { first: ["a"], second: ["c"] });
  assert.equal(onlyIn(attempt(["a"]), attempt(["a"])), null);
  assert.equal(onlyIn(attempt(["a"], {}, true), attempt(["b"])), null);
  assert.equal(sameChange(attempt(["a", "b"]), attempt(["b", "a"])), true);
  assert.equal(sameChange(attempt(["a"]), attempt(["b"])), false);
  assert.equal(sameChange(attempt(["a"], {}, true), attempt(["a"], {}, true)), false);
});

test("two tries can be compared once both are finished, the older one first", () => {
  const other = { id: "b", createdAt: "2026-12-23T11:00:00Z" };
  assert.equal(canCompare(run({ other: { ...other, state: "aside" } })), true);
  assert.equal(canCompare(run({ state: "aside", other: { ...other, state: "running" } })), false);
  assert.equal(canCompare(run({})), false);
  assert.match(otherLine(run({ state: "aside", other: { ...other, state: "running" } })), /another try is being worked on/i);
  assert.match(otherLine(run({ state: "running", other: { ...other, state: "aside" } })), /comes back/);
  const [a, b] = [run({}), run(other)];
  assert.deepEqual(inOrder(b, a).map((r) => r.id), ["a", "b"]);
});
