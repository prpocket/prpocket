import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { updateBranch } from "./update-branch.ts";

const PR = "11111111-1111-4111-8111-111111111111";
function world(over: Record<string, unknown> = {}, active: unknown[] = []) {
  const merges: unknown[][] = [];
  const github = {
    getPull: async () => ({ open: true, baseBranch: "dev", head: { owner: "me", repo: "r", branch: "fix" } }),
    getBranchSha: async (at: { owner: string; branch: string }) => (at.owner === "up" && at.branch === "dev" ? "d9" : null),
    mergeInto: async (...args: unknown[]) => (merges.push(args), true),
    ...over,
  };
  const deps = {
    pr: async (u: string) => (u === "u" ? { owner: "up", repo: "r", number: 1 } : null),
    store: { activeFor: async () => active as never },
    github: async () => github as never,
  };
  return { deps, merges };
}
const refuse = (status: number) => ({ mergeInto: async () => { throw new GitHubError("no", status); } });

test("merges the original project's base branch into the PR's own branch", async () => {
  const { deps, merges } = world();
  assert.deepEqual(await updateBranch(deps, "u", PR), { updated: true });
  assert.deepEqual(merges, [[{ owner: "me", repo: "r", branch: "fix" }, "d9", "Merge branch 'dev' of up/r into fix"]]);
});

test("leaves the branch alone during a Claude run, and for other users", async () => {
  const busy = world({}, [{}]);
  await assert.rejects(updateBranch(busy.deps, "u", PR), { code: "run_active" });
  await assert.rejects(updateBranch(world().deps, "someone", PR), { code: "not_found" });
  assert.equal(busy.merges.length, 0);
});

test("explains a conflict and missing access", async () => {
  await assert.rejects(updateBranch(world(refuse(409)).deps, "u", PR), /conflict has to be resolved/);
  await assert.rejects(updateBranch(world(refuse(403)).deps, "u", PR), /can't push to me\/r/);
});
