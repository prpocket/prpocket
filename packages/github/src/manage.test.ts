import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubRest } from "./index.ts";
import { toManagedItem } from "./manage.ts";

function client(...answers: unknown[]) {
  const calls: { method: string; path: string; body: any }[] = [];
  const fetch = async (url: unknown, init: RequestInit) => {
    calls.push({ method: init.method!, path: String(url).replace("https://api.github.com", ""), body: init.body && JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(answers[calls.length - 1] ?? {}));
  };
  return { calls, github: new GitHubRest({ token: "t", retryDelayMs: 0, fetch: fetch as unknown as typeof globalThis.fetch }) };
}
const item = { owner: "octocat", repo: "notes-app", number: 5 };
const repository = (viewerPermission: string, more: object = {}, archived = false) => ({
  isPrivate: false, isArchived: archived, viewerPermission,
  issueOrPullRequest: { __typename: "PullRequest", state: "OPEN", viewerDidAuthor: false, viewerCanReopen: false, headRefOid: "abc", author: { login: "hubot" }, ...more },
});

test("what someone may do follows from their role and the state", () => {
  const can = (...args: Parameters<typeof repository>) => {
    const { canTriage, canApprove, canClose, canReopen } = toManagedItem(repository(...args))!;
    return [canTriage, canApprove, canClose, canReopen];
  };
  assert.deepEqual(can("WRITE"), [true, true, true, false]);
  assert.deepEqual(can("TRIAGE"), [true, false, true, false]);
  assert.deepEqual(can("READ"), [false, false, false, false]);
  assert.deepEqual(can("READ", { viewerDidAuthor: true }), [false, false, true, false]);
  assert.deepEqual(can("ADMIN", { state: "CLOSED" }), [true, true, false, true]);
  assert.deepEqual(can("READ", { state: "CLOSED", viewerDidAuthor: true }), [false, false, false, false]);
  assert.deepEqual(can("READ", { state: "CLOSED", viewerCanReopen: true }), [false, false, false, true]);
  assert.deepEqual(can("ADMIN", { state: "MERGED" }), [true, true, false, false]);
  assert.deepEqual(can("ADMIN", {}, true), [false, false, false, false], "nothing can change in an archived project");
});

test("teams and people GitHub hides are left out", () => {
  const found = toManagedItem(repository("WRITE", {
    assignees: { nodes: [{ login: "octocat", name: "Octo Cat" }, null] },
    reviewRequests: { nodes: [{ requestedReviewer: {} }, { requestedReviewer: null }, { requestedReviewer: { login: "hubot", name: null } }] },
    suggestedReviewers: [{ reviewer: { login: "monalisa", name: " " } }, null],
  }))!;
  assert.deepEqual([found.assignees, found.requested, found.suggested], [[{ login: "octocat", name: "Octo Cat" }], [{ login: "hubot" }], [{ login: "monalisa" }]]);
  assert.equal(toManagedItem({ issueOrPullRequest: null }), null);
});

test("parts the user may not see don't hide the rest, and an unknown number is null", async () => {
  const partly = { data: { repository: repository("READ") }, errors: [{ type: "FORBIDDEN" }] };
  assert.equal((await client(partly).github.getManaged("octocat", "notes-app", 5))!.author, "hubot");
  const none = { data: { repository: repository("READ") }, errors: [{ type: "NOT_FOUND" }] };
  assert.equal(await client({ ...none, data: { repository: { ...none.data.repository, issueOrPullRequest: null } } }).github.getManaged("octocat", "notes-app", 5), null);
  await assert.rejects(client({ errors: [{ message: "timeout" }] }).github.getManaged("octocat", "notes-app", 5));
});

test("each change is one request", async () => {
  const { calls, github } = client({ assignees: [{ login: "hubot" }] }, { requested_reviewers: [] });
  assert.deepEqual(await github.setAssignee(item, "hubot", true), ["hubot"]);
  assert.deepEqual(await github.setReviewer(item, "hubot", false), []);
  await github.setState(item, "pull", "closed");
  await github.setState(item, "issue", "open");
  await github.approveRun("octocat", "notes-app", 77);
  assert.deepEqual(calls, [
    { method: "POST", path: "/repos/octocat/notes-app/issues/5/assignees", body: { assignees: ["hubot"] } },
    { method: "DELETE", path: "/repos/octocat/notes-app/pulls/5/requested_reviewers", body: { reviewers: ["hubot"] } },
    { method: "PATCH", path: "/repos/octocat/notes-app/pulls/5", body: { state: "closed" } },
    { method: "PATCH", path: "/repos/octocat/notes-app/issues/5", body: { state: "open" } },
    { method: "POST", path: "/repos/octocat/notes-app/actions/runs/77/approve", body: undefined },
  ]);
});

test("only runs that wait, and that can't hold the project's secrets, are offered", async () => {
  const run = (id: number, event: string, conclusion: string | null = "action_required") => ({ id, name: `run ${id}`, event, conclusion, html_url: "https://github.com/x" });
  const { calls, github } = client({ workflow_runs: [run(1, "pull_request"), run(2, "pull_request_target"), run(3, "workflow_run"), run(4, "pull_request", "success")] });
  assert.deepEqual((await github.listWaitingRuns("octocat", "notes-app", "abc")).map((r) => r.id), [1]);
  assert.equal(calls[0].path, "/repos/octocat/notes-app/actions/runs?head_sha=abc&status=action_required&per_page=100");
});
