import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError } from "../../../packages/github/src/index.ts";
import type { ManagedItem } from "../../../packages/github/src/manage.ts";
import { ApiError } from "./errors.ts";
import { approveWaiting, findPeople, getManage, getWaiting, type ManageDeps, manageRoute, setPerson, setState } from "./manage.ts";

const me = { id: "u", login: "octocat" };
const app = { owner: "octocat", repo: "notes-app" };
const SHA = "a".repeat(40);
const code = (c: string, message = /./) => (e: unknown) => e instanceof ApiError && e.code === c && message.test(e.message);

function world(over: Partial<ManagedItem> = {}) {
  const item: ManagedItem = {
    id: "PR_1", canEdit: true, canDraft: true, draft: false, locked: false,
    isPrivate: false, kind: "pull", author: "hubot", state: "open", canTriage: true, canApprove: true, canClose: true, canReopen: false,
    assignees: [{ login: "monalisa", name: "Mona" }], requested: [], suggested: [], headSha: SHA, ...over,
  };
  const state = {
    calls: [] as unknown[],
    fails: {} as Record<string, Error>,
    ignores: false,
    heads: [] as string[],
    waiting: [1, 2],
    truncated: false,
    files: [
      { path: "src/a.ts", status: "modified", additions: 1, deletions: 0, patch: "+a" },
      { path: "package-lock.json", status: "modified", additions: 9, deletions: 0 },
      { path: "package.json", status: "modified", additions: 1, deletions: 1, patch: "-a\n+b" },
      { path: ".github/workflows/ci.yml", status: "modified", additions: 1, deletions: 0, patch: "+run: x" },
    ] as { path: string; status: string; additions: number; deletions: number; patch?: string }[],
  };
  const write = async (name: string, ...call: unknown[]) => {
    if (state.fails[name]) throw state.fails[name];
    state.calls.push([name, ...call]);
  };
  const deps: ManageDeps = {
    store: { visit: async (_u, role, pull) => (state.calls.push(["visit", role, pull.number]), "new-id") },
    github: async () => ({
      getManaged: async (_o, _r, number) => (number === 12 ? { ...item, ...(state.heads.length ? { headSha: state.heads.shift() } : {}) } : null),
      findPeople: async (_o, _r, query) => ({ isPrivate: item.isPrivate, people: [{ login: query }] }),
      setAssignee: async (at, login, on) => (await write("assign", at.number, login, on), state.ignores ? ["monalisa"] : on ? ["monalisa", login] : []),
      setReviewer: async (at, login, on) => (await write("review", at.number, login, on), on ? [login] : []),
      setState: async (at, kind, to) => write("state", at.number, kind, to),
      postComment: async (at, body) => (await write("comment", at.number, body), { id: "1", url: "c" }),
      listWaitingRuns: async () => state.waiting.map((id) => ({ id, name: `run ${id}`, url: "https://github.com/x" })),
      approveRun: async (_o, _r, id) => write(`approve ${id}`),
      listFiles: async () => ({ files: state.files, truncated: state.truncated }),
      getPull: async () => ({ title: "T", url: "u", author: "hubot", updatedAt: "2026-12-21T00:00:00Z", open: true, headSha: SHA, branch: "b", head: null, mergeable: true }),
    }),
  };
  return { deps, state };
}

test("private projects, unknown numbers and odd names are not read", async () => {
  await assert.rejects(getManage(world().deps, app, 13), code("not_found"));
  await assert.rejects(getManage(world({ isPrivate: true }).deps, app, 12), code("not_found"));
  await assert.rejects(findPeople(world({ isPrivate: true }).deps, app, "a"), code("not_found"));
  await assert.rejects(getManage(world().deps, { owner: "octocat", repo: "../x" }, 12), code("invalid_request"));
  const view = await getManage(world().deps, app, 12);
  assert.equal("isPrivate" in view || "headSha" in view || "id" in view || "owner" in view, false);
  assert.equal(view.canLock, true);
});

test("one person is put on or off a list, and nothing is sent when nothing changes", async () => {
  const { deps, state } = world();
  assert.deepEqual(await setPerson(deps, app, 12, "assignees", { login: "octocat", on: true }), { people: [{ login: "monalisa", name: "Mona" }, { login: "octocat" }] });
  await setPerson(deps, app, 12, "assignees", { login: "MonaLisa", on: true });
  await setPerson(deps, app, 12, "reviewers", { login: "octocat", on: false });
  assert.deepEqual(state.calls, [["assign", 12, "octocat", true]]);
  await setPerson(deps, app, 12, "reviewers", { login: "octocat", on: true });
  assert.deepEqual(state.calls[1], ["review", 12, "octocat", true]);
});

test("people outside the team, the author as reviewer, and odd input are refused before GitHub is asked", async () => {
  const outside = world({ canTriage: false });
  await assert.rejects(setPerson(outside.deps, app, 12, "assignees", { login: "octocat", on: true }), code("invalid_request", /team/));
  const { deps, state } = world();
  await assert.rejects(setPerson(deps, app, 12, "reviewers", { login: "Hubot", on: true }), code("invalid_request", /someone else/));
  for (const input of [{}, { login: "a/b", on: true }, { login: ["octocat"], on: true }, { login: "octocat", on: "yes" }]) await assert.rejects(setPerson(deps, app, 12, "assignees", input), code("invalid_request"));
  await assert.rejects(setPerson(world({ kind: "issue" }).deps, app, 12, "reviewers", { login: "octocat", on: true }), code("invalid_request"));
  assert.deepEqual([...state.calls, ...outside.state.calls], []);
});

test("someone GitHub silently leaves out is not reported as assigned", async () => {
  const { deps, state } = world();
  state.ignores = true;
  await assert.rejects(setPerson(deps, app, 12, "assignees", { login: "stranger", on: true }), code("invalid_request", /didn't add stranger/));
  state.fails.review = new GitHubError("no", 422);
  await assert.rejects(setPerson(deps, app, 12, "reviewers", { login: "stranger", on: true }), code("invalid_request", /octocat\/notes-app/));
  state.fails.review = new GitHubError("no", 403);
  await assert.rejects(setPerson(deps, app, 12, "reviewers", { login: "stranger", on: true }), code("setup_incomplete", /installed/));
});

test("a pull request is closed first, then the message is posted", async () => {
  const { deps, state } = world();
  assert.deepEqual(await setState(deps, me, app, 12, { state: "closed", body: " Thank you. " }), { state: "closed", comment: "posted" });
  assert.deepEqual(state.calls, [["state", 12, "pull", "closed"], ["comment", 12, "Thank you."]]);
  state.fails.comment = new GitHubError("no", 500);
  assert.deepEqual(await setState(deps, me, app, 12, { state: "closed", body: "x" }), { state: "closed", comment: "failed" });
  state.calls.length = 0;
  state.fails = { state: new GitHubError("no", 403) };
  await assert.rejects(setState(deps, me, app, 12, { state: "closed", body: "x" }), code("setup_incomplete"));
  assert.deepEqual(state.calls, [], "no message when it stays open");
});

test("closing is refused for issues, closed ones and people who may not", async () => {
  for (const over of [{ kind: "issue" as const }, { state: "closed" as const }, { state: "merged" as const }, { canClose: false }]) {
    const { deps, state } = world(over);
    await assert.rejects(setState(deps, me, app, 12, { state: "closed" }), code("invalid_request"));
    assert.deepEqual(state.calls, []);
  }
  for (const input of [{}, { state: "merged" }, { state: "closed", body: 5 }, { state: "closed", body: "x".repeat(10_001) }]) await assert.rejects(setState(world().deps, me, app, 12, input), code("invalid_request"));
});

test("reopening answers where to read the pull request, and says why GitHub can't", async () => {
  const { deps, state } = world({ state: "closed", canReopen: true });
  assert.deepEqual(await setState(deps, me, app, 12, { state: "open" }), { state: "open", id: "new-id" });
  assert.deepEqual(state.calls, [["state", 12, "pull", "open"], ["visit", "reviewer", 12]]);
  state.fails.state = new GitHubError("no", 422);
  await assert.rejects(setState(deps, me, app, 12, { state: "open" }), code("invalid_request", /branch/));
  assert.deepEqual(await setState(world({ kind: "issue", state: "closed", canReopen: true }).deps, me, app, 12, { state: "open" }), { state: "open" });
  await assert.rejects(setState(world({ state: "closed" }).deps, me, app, 12, { state: "open" }), code("invalid_request", /team/));
  await assert.rejects(setState(world({ state: "merged" }).deps, me, app, 12, { state: "open" }), code("invalid_request", /merged/));
});

test("waiting checks come with the build files, workflows first, and say what is missing", async () => {
  const { deps, state } = world();
  const found = await getWaiting(deps, app, 12);
  assert.deepEqual(found.files.map((f) => [f.path, f.patch]), [[".github/workflows/ci.yml", "+run: x"], ["package.json", "-a\n+b"], ["package-lock.json", undefined]]);
  assert.deepEqual([found.headSha, found.others, found.truncated, found.runs.length], [SHA, 1, true, 2]);
  state.files = state.files.filter((f) => f.path !== "package-lock.json");
  assert.equal((await getWaiting(deps, app, 12)).truncated, false);
  state.files[1].additions = 40;
  const cut = await getWaiting(deps, app, 12);
  assert.deepEqual([cut.truncated, cut.files[1].patch], [true, undefined], "a patch that lacks lines is not shown as if it were whole");
  state.files = [{ path: "Makefile", status: "added", additions: 1, deletions: 0, patch: "+a \u202e b" }];
  assert.match((await getWaiting(deps, app, 12)).files[0].note ?? "", /hidden characters/);
  state.files = [];
  state.truncated = true;
  assert.equal((await getWaiting(deps, app, 12)).truncated, true);
});

test("a push while reading is read again, then given up", async () => {
  const { deps, state } = world();
  state.heads = ["a", "b", "b"];
  assert.equal((await getWaiting(deps, app, 12)).headSha, "b");
  state.heads = ["a", "b", "c"];
  await assert.rejects(getWaiting(deps, app, 12), code("branch_moved"));
});

test("only the runs that were shown are started, for the commit that was read", async () => {
  const { deps, state } = world();
  state.waiting = [1, 2, 3];
  assert.deepEqual(await approveWaiting(deps, app, 12, { headSha: SHA, runs: [1, 2, 9] }), { started: 2 });
  assert.deepEqual(state.calls, [["approve 1"], ["approve 2"]]);
  state.calls.length = 0;
  await assert.rejects(approveWaiting(deps, app, 12, { headSha: "b".repeat(40), runs: [1] }), code("branch_moved"));
  await assert.rejects(approveWaiting(deps, app, 12, { headSha: SHA, runs: [9] }), code("invalid_request", /no longer wait/));
  await assert.rejects(approveWaiting(world({ canApprove: false }).deps, app, 12, { headSha: SHA, runs: [1] }), code("invalid_request", /write/));
  for (const input of [{}, { headSha: SHA }, { headSha: SHA, runs: [] }, { headSha: SHA, runs: ["1"] }, { headSha: SHA, runs: [-1] }, { runs: [1] }]) await assert.rejects(approveWaiting(deps, app, 12, input), code("invalid_request"));
  assert.deepEqual(state.calls, []);
});

test("a refusal half way says how many started", async () => {
  const { deps, state } = world();
  state.fails["approve 2"] = new GitHubError("no", 403);
  await assert.rejects(approveWaiting(deps, app, 12, { headSha: SHA, runs: [1, 2] }), code("setup_incomplete", /^1 of 2 started\. GitHub refused/));
});

test("routes", () => {
  const at = (method: string, path: string) => manageRoute(method, `https://x.test/functions/v1/projects/octocat/notes-app${path}`);
  assert.deepEqual(at("GET", "/people?q=mona"), { name: "people", ...app, query: "mona" });
  assert.deepEqual(at("GET", "/waiting/12"), { name: "waiting", ...app, number: 12 });
  assert.deepEqual(at("POST", "/waiting/12"), { name: "approve", ...app, number: 12 });
  for (const kind of ["assignees", "reviewers", "state"]) assert.deepEqual(at("POST", `/${kind}/12`), { name: kind, ...app, number: 12 });
  for (const [method, path] of [["POST", "/manage/12"], ["GET", "/state/12"], ["GET", "/manage/x"], ["POST", "/state/12/merge"], ["GET", ""], ["POST", "/pulls/12"], ["GET", "/labels/12"]]) assert.equal(at(method, path), null);
});
