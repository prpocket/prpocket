import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError } from "../../../packages/github/src/index.ts";
import type { ManagedItem } from "../../../packages/github/src/manage.ts";
import { changeItem, type EditDeps, type EditName } from "./edit.ts";
import { ApiError } from "./errors.ts";
import { manageRoute } from "./manage.ts";

const me = { id: "u", login: "octocat" };
const app = { owner: "octocat", repo: "notes-app" };
const code = (c: string, message = /./) => (e: unknown) => e instanceof ApiError && e.code === c && message.test(e.message);

function world(over: Partial<ManagedItem> = {}) {
  const item: ManagedItem = {
    id: "PR_1", isPrivate: false, kind: "pull", author: "octocat", state: "open", canTriage: false, canApprove: false, canClose: true, canReopen: false,
    canEdit: true, canDraft: true, draft: false, locked: false, assignees: [], requested: [], suggested: [], headSha: "a", ...over,
  };
  const calls: unknown[] = [];
  const state = { calls, fail: null as Error | null, text: { title: "Old", body: "One\r\nTwo" }, comments: { c1: { author: "Octocat", body: "x", number: 12 }, c2: { author: "hubot", body: "x", number: 12 }, c3: { author: "octocat", body: "x", number: 99 }, c4: { author: "octocat", body: "x".repeat(10_001), number: 12 } } as Record<string, { author: string; body: string; number: number }>, milestone: undefined as number | null | undefined };
  const write = async (...call: unknown[]) => {
    if (state.fail) throw state.fail;
    calls.push(call);
  };
  const deps: EditDeps = {
    github: async () => ({
      getManaged: async (_o, _r, number) => (number === 12 ? item : null),
      getText: async () => state.text,
      setText: async (_i, kind, text) => (await write("text", kind, text), { ...state.text, ...text }),
      setDraft: async (id, draft) => write("draft", id, draft),
      postComment: async (_i, body) => (await write("comment", body), { id: "1", url: "u" }),
      getComment: async (_o, _r, id) => state.comments[id] ?? null,
      editComment: async (_o, _r, id, body) => write("edit", id, body),
      deleteComment: async (_o, _r, id) => write("delete", id),
      react: async (_o, _r, id, content, on) => write("react", id, content, on),
      setLocked: async (_i, locked) => write("lock", locked),
      listMilestones: async () => [{ number: 3, title: "2.0" }],
      setMilestone: async (_i, number) => (await write("milestone", number), state.milestone === undefined ? number : state.milestone),
    }),
  };
  return { state, calls, go: (name: EditName, input: Record<string, unknown> = {}, number = 12) => changeItem(deps, me, app, number, name, async () => input) };
}

test("only what is different is sent, and a change someone else made is never overwritten", async () => {
  const { go, calls, state } = world();
  const was = { title: "Old", body: "One\nTwo" };
  assert.deepEqual(await go("writeText", { title: " New ", body: "One\nTwo", was }), { title: "New", body: "One\r\nTwo" });
  await go("writeText", { title: "Old", body: "One\nTwo", was });
  await go("writeText", { title: "Old", body: "", was });
  assert.deepEqual(calls, [["text", "pull", { title: "New" }], ["text", "pull", { body: "" }]]);
  state.text = { title: "Old", body: "Changed" };
  await assert.rejects(go("writeText", { title: "New", body: "x", was }), code("branch_moved", /while you were writing/));
  for (const input of [{}, { title: "A", body: "B" }, { title: " ", body: "", was }, { title: "x".repeat(300), body: "", was }, { title: "A", body: "x".repeat(70_000), was }]) await assert.rejects(go("writeText", input), code("invalid_request"));
  assert.equal(calls.length, 2);
  await assert.rejects(world({ canEdit: false }).go("readText"), code("invalid_request"));
  await assert.rejects(world({ isPrivate: true }).go("readText"), code("not_found"));
  await assert.rejects(world({ isPrivate: true }).go("writeText", { title: "New", body: "x", was }), code("not_found"));
});

test("a draft is only changed when it has to be, by someone who may, on an open pull request", async () => {
  const { go, calls } = world();
  assert.deepEqual(await go("draft", { draft: true }), { draft: true });
  await go("draft", { draft: false });
  assert.deepEqual(calls, [["draft", "PR_1", true]]);
  await assert.rejects(go("draft", { draft: "yes" }), code("invalid_request"));
  await assert.rejects(world({ canDraft: false }).go("draft", { draft: true }), code("invalid_request", /author/));
  await assert.rejects(world({ canDraft: false, state: "closed" }).go("draft", { draft: true }), code("invalid_request", /open/));
  await assert.rejects(world({ kind: "issue", draft: undefined }).go("draft", { draft: true }), code("invalid_request", /issue/));
});

test("comments are posted as written, and a refusal says what is missing", async () => {
  const { go, calls, state } = world();
  assert.deepEqual(await go("comment", { body: " Hi " }), { url: "u" });
  assert.deepEqual(calls, [["comment", "Hi"]]);
  for (const body of [undefined, " ", "x".repeat(10_001)]) await assert.rejects(go("comment", { body }), code("invalid_request"));
  await assert.rejects(world({ locked: true }).go("comment", { body: "Hi" }), code("invalid_request", /locked/));
  await world({ locked: true, canApprove: true }).go("comment", { body: "Hi" });
  state.fail = new GitHubError("no", 403);
  await assert.rejects(go("comment", { body: "Hi" }), code("setup_incomplete", /installed on octocat\/notes-app/));
  await assert.rejects(go("comment", { body: "Hi" }, 13), code("not_found"));
});

test("only the user's own comments on this pull request can be changed", async () => {
  const { go, calls } = world({ canTriage: true, canApprove: true });
  assert.deepEqual(await go("changeComment", { comment: "c1", body: "Better" }), { deleted: false });
  assert.deepEqual(await go("changeComment", { comment: "c4", delete: true }), { deleted: true });
  assert.deepEqual(calls, [["edit", "c1", "Better"], ["delete", "c4"]]);
  await assert.rejects(go("changeComment", { comment: "c2", delete: true }), code("invalid_request", /own/));
  await assert.rejects(go("changeComment", { comment: "c3", delete: true }), code("not_found"));
  await assert.rejects(go("changeComment", { comment: "c4", body: "short" }), code("invalid_request", /too long/));
  await assert.rejects(go("changeComment", { comment: "c1" }), code("invalid_request"));
  await assert.rejects(go("changeComment", { comment: 1, delete: true }), code("not_found"));
  assert.equal(calls.length, 2);
});

test("reactions, locking and milestones", async () => {
  const { go, calls } = world();
  await go("react", { comment: "c2", content: "heart", on: true });
  await assert.rejects(go("react", { comment: "c2", content: "smile", on: true }), code("invalid_request"));
  await assert.rejects(go("react", { comment: "c3", content: "heart", on: true }), code("not_found"));
  await assert.rejects(go("lock", { locked: true }), code("invalid_request", /team/));
  await assert.rejects(go("setMilestone", { milestone: 3 }), code("invalid_request", /team/));
  assert.deepEqual(calls, [["react", "c2", "heart", true]]);

  const team = world({ canTriage: true, canApprove: true });
  assert.deepEqual(await team.go("lock", { locked: true }), { locked: true });
  await team.go("lock", { locked: false });
  assert.deepEqual(await team.go("setMilestone", { milestone: 3 }), { milestone: { number: 3, title: "2.0" } });
  assert.deepEqual(await team.go("setMilestone", { milestone: null }), { milestone: null });
  assert.deepEqual(await team.go("milestones"), { milestones: [{ number: 3, title: "2.0" }] });
  await assert.rejects(team.go("setMilestone", { milestone: 4 }), code("invalid_request", /no longer/));
  await assert.rejects(team.go("setMilestone", { milestone: "3" }), code("invalid_request"));
  team.state.milestone = null;
  await assert.rejects(team.go("setMilestone", { milestone: 3 }), code("invalid_request", /write access/));
  assert.deepEqual(team.calls.slice(0, 3), [["lock", true], ["milestone", 3], ["milestone", null]]);
});

test("addresses", () => {
  const at = (method: string, path: string) => manageRoute(method, `https://x.test/functions/v1/projects/octocat/notes-app${path}`)?.name ?? null;
  assert.deepEqual([at("GET", "/text/12"), at("POST", "/text/12"), at("POST", "/draft/12"), at("POST", "/comments/12"), at("POST", "/comment/12"), at("GET", "/milestones/12"), at("DELETE", "/comment/12"), at("POST", "/draft/x")],
    ["readText", "writeText", "draft", "comment", "changeComment", "milestones", null, null]);
});
