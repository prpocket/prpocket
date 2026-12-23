import assert from "node:assert/strict";
import { test } from "node:test";
import type { BranchCommit } from "../../../packages/github/src/staged.ts";
import { rerunChecks } from "./rerun.ts";

const PR = "11111111-1111-4111-8111-111111111111";

function world() {
  const state = {
    allowed: false,
    active: [] as unknown[],
    pull: { open: true, headSha: "c1", baseBranch: "dev", head: { owner: "me", repo: "r", branch: "fix" } as object | null },
    tip: "c1",
    last: { sha: "c1", tree: "files", parents: ["b0"], message: "Fix total\n\nWhy.", login: "me", email: "me@example.test" } as BranchCommit,
    made: [] as unknown[],
    moves: [] as unknown[],
    asked: [] as unknown[],
  };
  const deps = {
    pr: async (u: string) => (u === "u" ? { owner: "up", repo: "r", number: 1 } : null),
    store: { activeFor: async () => state.active as never },
    github: async () =>
      ({
        getPull: async () => state.pull,
        getLogin: async () => "me",
        getBranchSha: async () => state.tip,
        branchCommits: async () => ({ mergeBase: "b0", commits: [state.last] }),
        rerunFailed: async (...args: unknown[]) => (state.asked.push(args), state.allowed),
        commitTree: async (_: unknown, commit: unknown) => (state.made.push(commit), "new1"),
        replaceBranch: async (...args: unknown[]) => void state.moves.push(args),
      }) as never,
  };
  return { state, deps };
}

test("asks GitHub first, and never pushes without being told to", async () => {
  const { state, deps } = world();
  assert.deepEqual(await rerunChecks(deps, "u", PR, { headSha: "c1" }), { started: false, headSha: "c1" });
  state.allowed = true;
  // Restarting doesn't touch the branch, so Claude may be working.
  state.active = [{}];
  assert.deepEqual(await rerunChecks(deps, "u", PR, { headSha: "c1", push: "true" }), { started: true, headSha: "c1" });
  assert.deepEqual(state.asked, [["up", "r", "c1"], ["up", "r", "c1"]]);
  assert.deepEqual([state.made, state.moves], [[], []]);
});

test("a push saves the last commit again, with the same files, message and place", async () => {
  const { state, deps } = world();
  // Also when it is a merge.
  state.last.parents = ["b0", "b5"];
  assert.deepEqual(await rerunChecks(deps, "u", PR, { headSha: "c1", push: true }), { started: true, headSha: "new1" });
  const [{ tree, parents, message }] = state.made as Record<string, unknown>[];
  assert.deepEqual([tree, parents, message], ["files", ["b0", "b5"], "Fix total\n\nWhy."]);
  assert.deepEqual(state.moves, [[{ owner: "me", repo: "r", branch: "fix" }, "c1", "new1"]]);
});

test("refuses other users, a moved or closed PR, an active run and someone else's commit", async () => {
  const refuses = async (change: (s: ReturnType<typeof world>["state"]) => void, code: string, user = "u", sent: object = { headSha: "c1", push: true }) => {
    const { state, deps } = world();
    change(state);
    await assert.rejects(rerunChecks(deps, user, PR, sent), { code });
    assert.deepEqual([state.made, state.moves, state.asked], [[], [], []]);
  };
  await refuses(() => {}, "not_found", "someone");
  await refuses(() => {}, "invalid_request", "u", { push: true });
  await refuses(() => {}, "branch_moved", "u", { headSha: "older" });
  await refuses((s) => void (s.tip = "newer"), "branch_moved");
  await refuses((s) => void (s.pull.open = false), "not_found");
  await refuses((s) => void (s.pull.head = null), "invalid_request");
  await refuses((s) => void (s.active = [{}]), "run_active");
  await refuses((s) => void Object.assign(s.last, { login: "ada", email: "ada@example.test" }), "invalid_request");
  await refuses((s) => void (s.last.sha = "other"), "invalid_request");
});
