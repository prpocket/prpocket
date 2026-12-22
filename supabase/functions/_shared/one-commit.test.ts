import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubError } from "../../../packages/github/src/index.ts";
import type { BranchCommit } from "../../../packages/github/src/staged.ts";
import { asksForOneCommit, offerForPull, offerForPush, squash } from "./one-commit.ts";

const PR = "11111111-1111-4111-8111-111111111111";
const CLAUDE = { login: "github-actions[bot]", email: "41898282+claude[bot]@users.noreply.github.com" };
const commit = (sha: string, parents: string[], more: Partial<BranchCommit> = {}): BranchCommit =>
  ({ sha, tree: `tree-${sha}`, parents, message: `Work ${sha}`, login: "me", email: "me@example.test", ...more });

/** base0 <- c1 <- m2 (merges base5) <- c3, on a project whose branch has base0 and base5. */
function world() {
  const state = {
    commits: [
      commit("c1", ["base0"], { message: "Fix total\n\nCo-Authored-By: Claude <noreply@anthropic.com>" }),
      commit("m2", ["c1", "base5"], { login: "maintainer" }),
      commit("c3", ["m2"], CLAUDE),
    ] as BranchCommit[] | null,
    mergeBase: "base5",
    inBase: true,
    pull: { open: true, headSha: "c3", baseBranch: "dev", head: { owner: "me", repo: "r", branch: "fix" } as object | null },
    tip: "c3",
    active: [] as unknown[],
    refuse: null as Error | null,
    checks: [{ name: "Single Commit Check", state: "failed", url: "" }],
    file: null as string | null,
    made: [] as unknown[],
    moves: [] as unknown[],
  };
  const github = {
    getPull: async () => state.pull,
    getLogin: async () => "Me",
    getBranchSha: async () => state.tip,
    branchCommits: async () => state.commits && { mergeBase: state.mergeBase, commits: state.commits },
    contains: async () => state.inBase,
    listChecks: async () => state.checks,
    getFile: async () => {
      if (state.file === null) throw new GitHubError("no", 502);
      return state.file;
    },
    commitTree: async (...args: unknown[]) => (state.made.push(args), "new1"),
    replaceBranch: async (...args: unknown[]) => {
      if (state.refuse) throw state.refuse;
      state.moves.push(args);
    },
  } as never;
  const deps = {
    pr: async (u: string) => (u === "u" ? { owner: "up", repo: "r", number: 1 } : null),
    store: { activeFor: async () => state.active as never },
    github: async () => github,
  };
  const offer = () => offerForPull(github, { owner: "up", repo: "r" }, state.pull as never, "me", async () => state.checks as never);
  return { state, deps, github, offer };
}
const body = { headSha: "c3" };

test("combines the PR's commits on the newest base commit it has, with exactly the head's files", async () => {
  const { state, deps, offer } = world();
  assert.deepEqual(await offer(), { wanted: true, commits: 2, message: "Fix total" });
  assert.deepEqual(await squash(deps, "u", PR, body), { headSha: "new1" });
  const [[head, made]] = state.made as [unknown, Record<string, unknown>][];
  assert.deepEqual([made.tree, made.parent, made.message], ["tree-c3", "base5", "Fix total"]);
  assert.deepEqual(state.moves, [[head, "c3", "new1"]]);
  assert.deepEqual(head, { owner: "me", repo: "r", branch: "fix" });
});

test("refuses, and offers nothing, when someone's work would lose its author or anything is unclear", async () => {
  type State = ReturnType<typeof world>["state"];
  const last = (more: Partial<BranchCommit>) => (s: State) => void Object.assign(s.commits![2], more);
  const cases: Record<string, (s: State) => void> = {
    "another author": last({ login: "ada", email: "ada@example.test" }),
    "an author without an account": last({ login: null, email: "x@example.test" }),
    "a bot that is not Claude": last({ login: "github-actions[bot]", email: "41898282+github-actions[bot]@users.noreply.github.com" }),
    "a co-author": last({ message: "x\n\nCo-authored-by: Ada <ada@example.test>" }),
    "a person called Claude": last({ message: "x\n\nCO-AUTHORED-BY: Claude Monet <claude@example.test>" }),
    "a co-author without an email": last({ message: "x\n\nCo-authored-by: Ada" }),
    "commits not all listed": (s) => void (s.commits = null),
    "a list without the tip": (s) => void s.commits!.pop(),
    "crossed histories": (s) => void (s.inBase = false),
    "a merge base the branch doesn't build on": (s) => void (s.mergeBase = "elsewhere"),
  };
  for (const [name, change] of Object.entries(cases)) {
    const { state, deps, offer } = world();
    change(state);
    assert.equal(await offer(), undefined, name);
    await assert.rejects(squash(deps, "u", PR, body), { code: "invalid_request" }, name);
    assert.deepEqual([state.made, state.moves], [[], []], name);
  }
});

test("the user may be named as co-author of Claude's commit", async () => {
  for (const email of ["me@users.noreply.github.com", "12+Me@users.noreply.github.com", "me@example.test"]) {
    const { state, offer } = world();
    state.commits![2].message = `x\n\nCo-authored-by: Me <${email}>`;
    assert.equal((await offer())?.commits, 2, email);
  }
});

test("squash refuses other users, a moved branch, an active run, a closed PR and a single commit", async () => {
  const refuses = async (change: (s: ReturnType<typeof world>["state"]) => void, code: string, user = "u", sent: object = body) => {
    const { state, deps } = world();
    change(state);
    await assert.rejects(squash(deps, user, PR, sent), { code });
    assert.deepEqual([state.made, state.moves], [[], []]);
  };
  await refuses(() => {}, "not_found", "someone");
  await refuses(() => {}, "invalid_request", "u", {});
  await refuses(() => {}, "branch_moved", "u", { headSha: "older" });
  await refuses((s) => void (s.tip = "newer"), "branch_moved");
  await refuses((s) => void (s.active = [{}]), "run_active");
  await refuses((s) => void (s.pull.open = false), "not_found");
  await refuses((s) => void (s.pull.head = null), "invalid_request");
  await refuses((s) => void s.commits!.splice(0, 3, commit("c3", ["base5"])), "invalid_request");
});

test("explains why GitHub did not replace the branch", async () => {
  for (const [error, code] of [
    [new GitHubError("moved", 409), "branch_moved"],
    [new GitHubError("no", 403), "setup_incomplete"],
    [new GitHubError("protected", 200), "github_error"],
    [new GitHubError("silent", 0), "github_error"],
    [new Error("refusing to replace the history of the default branch"), "invalid_request"],
  ] as const) {
    const { state, deps } = world();
    state.refuse = error;
    await assert.rejects(squash(deps, "u", PR, body), { code });
  }
});

test("a push is counted as the one commit or merge it becomes", async () => {
  const { state, github } = world();
  const offer = (before: string) => offerForPush(github, { owner: "up", repo: "r", number: 1 }, before, "c3");
  assert.equal((await offer("m2"))?.commits, 2, "Claude's commit on top of the user's");
  assert.equal(await offer("c1"), undefined, "Claude merged: still one commit");
  state.commits = null;
  assert.equal(await offer("m2"), undefined);
});

test("a project wants one commit only when it clearly says so", async () => {
  for (const yes of [
    "- **Squash Requirement:** If your PR contains more than 1 commit, you must squash them. Merge commits are not counted.",
    "Please squash your work into a single commit before merging.",
    "Keep one commit per pull request.",
  ]) assert.equal(asksForOneCommit(yes), true, yes);
  for (const no of [
    "We squash everything into one commit when merging.",
    "You don't need to squash into one commit.",
    "Commits are combined with squash and merge into one commit.",
    "```\ngit squash to one commit\n```",
    "Write good commits.",
  ]) assert.equal(asksForOneCommit(no), false, no);
  const { state, offer } = world();
  state.checks = [];
  assert.equal((await offer())?.wanted, false, "an unreadable file is not a wish");
  state.file = "One commit per PR";
  assert.equal((await offer())?.wanted, true);
});
