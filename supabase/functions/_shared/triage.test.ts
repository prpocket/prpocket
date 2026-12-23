import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import { answerIssue, changeLabels, closeIssue, getLabels, type TriageDeps } from "./triage.ts";

const ISSUE = "44444444-4444-4444-8444-444444444444";
const me = { id: "u", login: "me" };
const app = { owner: "up", repo: "app" };
const code = (c: string, message = /./) => (e: unknown) => e instanceof ApiError && e.code === c && message.test(e.message);

function world() {
  const state = { calls: [] as unknown[], isPrivate: false, fails: null as Error | null };
  const write = async (...call: unknown[]) => {
    if (state.fails) throw state.fails;
    state.calls.push(call);
  };
  const label = (name: string) => ({ name, color: "ff0000" });
  const deps: TriageDeps = {
    issues: { get: async (user, id) => (user === "u" && id === ISSUE ? { id, ...app, number: 12, title: "t", url: "u", branch: null } : null) },
    github: async () => ({
      getLabels: async (_o, _r, number) => (number === 12 ? { isPrivate: state.isPrivate, canTriage: true, all: ["bug", "docs", "ui"].map(label), on: ["bug"] } : null),
      addLabels: async (at, names) => write("add", at.number, names),
      removeLabel: async (at, name) => write("remove", at.number, name),
      postComment: async (at, body) => (await write("comment", at.number, body), { id: "1", url: "c1" }),
      closeIssue: async (at, reason) => write("close", at.number, reason),
    }),
  };
  return { state, deps };
}

test("only real changes to labels are sent", async () => {
  const { state, deps } = world();
  const { labels } = await changeLabels(deps, app, 12, { add: ["bug", "ui", "ui"], remove: ["docs"] });
  assert.deepEqual(state.calls, [["add", 12, ["ui"]]]);
  assert.deepEqual(labels.map((l) => l.name), ["bug", "ui"]);
  await changeLabels(deps, app, 12, { remove: ["bug"] });
  assert.deepEqual(state.calls[1], ["remove", 12, "bug"]);
});

test("a label the project doesn't have is never created", async () => {
  const { state, deps } = world();
  await assert.rejects(changeLabels(deps, app, 12, { add: ["ui", "new"] }), code("invalid_request", /"new"/));
  for (const add of ["ui", [1], [""], Array(21).fill("ui")]) await assert.rejects(changeLabels(deps, app, 12, { add }), code("invalid_request"));
  assert.deepEqual(state.calls, []);
});

test("a label called \".\" is refused before anything is written", async () => {
  const { state, deps } = world();
  await assert.rejects(changeLabels(deps, app, 12, { add: ["ui"], remove: ["."] }), code("invalid_request", /on GitHub/));
  assert.deepEqual(state.calls, []);
});

test("private projects and unknown numbers are not found", async () => {
  const { state, deps } = world();
  assert.equal("isPrivate" in (await getLabels(deps, app, 12)), false);
  await assert.rejects(getLabels(deps, app, 13), code("not_found"));
  await assert.rejects(getLabels(deps, { owner: "up", repo: "../x" }, 12), code("invalid_request"));
  state.isPrivate = true;
  await assert.rejects(changeLabels(deps, app, 12, { add: ["ui"] }), code("not_found"));
  assert.deepEqual(state.calls, []);
});

test("answers and closes only the user's own stored issue", async () => {
  const { state, deps } = world();
  assert.deepEqual(await answerIssue(deps, me, ISSUE, { body: "  Fixed in 2.0 " }), { url: "c1" });
  await closeIssue(deps, me, ISSUE, { reason: "completed" });
  assert.deepEqual(state.calls, [["comment", 12, "Fixed in 2.0"], ["close", 12, "completed"]]);
  await assert.rejects(answerIssue(deps, me, ISSUE, { body: " " }), code("invalid_request"));
  await assert.rejects(answerIssue(deps, me, ISSUE, { body: "x".repeat(10_001) }), code("invalid_request"));
  await assert.rejects(closeIssue(deps, me, ISSUE, { reason: "spam" }), code("invalid_request"));
  await assert.rejects(answerIssue(deps, { id: "other", login: "o" }, ISSUE, { body: "x" }), code("not_found"));
  assert.equal(state.calls.length, 2);
});

test("a refusal says what to do, and an unclear failure says to look first", async () => {
  const { state, deps } = world();
  const answer = () => answerIssue(deps, me, ISSUE, { body: "x" });
  state.fails = new GitHubError("no", 403);
  await assert.rejects(answer(), code("setup_incomplete", /installed on up\/app/));
  state.fails = new GitHubError("no answer", 0);
  await assert.rejects(answer(), code("github_error", /before you try again/));
  state.fails = new GitHubError("sign in", 401);
  await assert.rejects(answer(), GitHubError);
});
