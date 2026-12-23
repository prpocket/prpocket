import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { openSetupPull, SETUP_BRANCH } from "./setup-pull.ts";

const PR = "11111111-1111-4111-8111-111111111111";
function world(over: Record<string, unknown> = {}) {
  const calls: unknown[][] = [];
  const log = (name: string, result?: unknown) => async (...args: unknown[]) => (calls.push([name, ...args]), result);
  const github = {
    getPull: async () => ({ open: true, head: { owner: "me", repo: "r", branch: "fix" } }),
    getDefaultBranch: async () => "dev",
    getBranchSha: async ({ branch }: { branch: string }) => (branch === "dev" ? "d1" : null),
    getFile: async () => '{"scripts":{"test":"jest"}}',
    listRoot: async () => ["package-lock.json"],
    createBranch: log("branch"),
    putFile: log("file"),
    findOwnPull: async () => null,
    getLogin: async () => "me",
    findFork: async () => ({ owner: "me", repo: "my-copy" }),
    openOwnPull: log("pull", "https://github.com/me/r/pull/1"),
    ...over,
  };
  const deps = { pr: async (u: string) => (u === "u" ? { owner: "up", repo: "r", number: 1 } : null), github: async () => github as never };
  return { calls, deps };
}

test("opens a setup PR inside the fork, and only there", async () => {
  const { calls, deps } = world();
  assert.deepEqual(await openSetupPull(deps, "u", PR), { url: "https://github.com/me/r/pull/1", check: "npm test" });
  assert.deepEqual(calls.map((c) => c[0]), ["branch", "file", "pull"]);
  for (const call of calls) assert.deepEqual(call[1], { owner: "me", repo: "r", branch: SETUP_BRANCH });
  assert.equal(calls[0][2], "d1");
  assert.match(String(calls[1][3]), /\(npm ci\)/);
  assert.equal(calls[2][2], "dev");
  await openSetupPull({ ...deps, backend: "https://backend.example" }, "u", PR);
  assert.match(String(calls.at(-2)![3]), /SERVER: https:\/\/backend\.example\/functions\/v1\/references\n/);
});

test("a newer workflow starts from the fork's newest code, not from the branch of the setup before", async () => {
  const branches: Record<string, string> = { dev: "d2", [SETUP_BRANCH]: "s1" };
  const { calls, deps } = world({
    getBranchSha: async ({ branch }: { branch: string }) => branches[branch] ?? null,
    createBranch: async ({ branch }: { branch: string }, sha: string) => {
      if (branches[branch]) throw new GitHubError("Reference already exists", 422);
      branches[branch] = sha;
    },
  });
  await openSetupPull(deps, "u", PR);
  assert.deepEqual(branches, { dev: "d2", [SETUP_BRANCH]: "s1", [`${SETUP_BRANCH}-2`]: "d2" }, "the old branch is left alone");
  assert.deepEqual(calls.map((c) => c[0]), ["file", "pull"]);
});

test("returns the open setup PR instead of a second one", async () => {
  const { calls, deps } = world({
    getBranchSha: async ({ branch }: { branch: string }) => (branch === "dev" ? "d2" : branch === `${SETUP_BRANCH}-3` ? null : "s1"),
    findOwnPull: async ({ branch }: { branch: string }) => (branch === `${SETUP_BRANCH}-2` ? "https://github.com/me/r/pull/9" : null),
  });
  assert.equal((await openSetupPull(deps, "u", PR)).url, "https://github.com/me/r/pull/9");
  assert.equal(calls.length, 0);
});

test("says which permission is missing, and hides other users' PRs", async () => {
  const no = async () => { throw new GitHubError("no", 403); };
  await assert.rejects(openSetupPull(world({ createBranch: no }).deps, "u", PR), /Install the PRPocket GitHub App on me\/r/);
  await assert.rejects(openSetupPull(world({ putFile: no }).deps, "u", PR), /Accept its new permissions/);
  await assert.rejects(openSetupPull(world().deps, "v", PR), { code: "not_found" });
});

test("for someone else's PR it is opened in the user's own fork, never in the author's", async () => {
  const seen: string[] = [];
  const { deps } = world({ openOwnPull: async (head: { owner: string; repo: string }) => (seen.push(`${head.owner}/${head.repo}`), "https://github.com/me/my-copy/pull/1") });
  await openSetupPull({ ...deps, pr: async () => ({ owner: "up", repo: "r", number: 1, role: "reviewer" as const }) }, "u", PR);
  assert.deepEqual(seen, ["me/my-copy"]);
});
