import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ClaudeCommentAdapter,
  ClaudeWorkflowAdapter,
  FIX_WORKFLOW,
  runTitle,
  type AgentTask,
  type GitHubClient,
  type WorkflowRun,
} from "./index.ts";

const task: AgentTask = {
  pr: { owner: "upstream", repo: "app", number: 7 },
  head: { owner: "me", repo: "app", branch: "fix/total" },
  instruction: "  fix the failing test ",
};

function fakeGitHub() {
  const state = {
    sha: "aaa",
    run: null as WorkflowRun | null,
    started: [] as unknown[],
    comments: [] as unknown[],
    queries: [] as unknown[],
  };
  const client: GitHubClient = {
    getDefaultBranch: async () => "main",
    getBranchSha: async () => state.sha,
    postComment: async (pr, body) => {
      state.comments.push({ pr, body });
      return { id: "c1", url: "https://example.test/c1" };
    },
    startWorkflow: async (request) => void state.started.push(request),
    findWorkflowRun: async (query) => {
      state.queries.push(query);
      return state.run;
    },
  };
  return { state, client };
}

const done = (conclusion: string | null): WorkflowRun => ({
  status: "completed",
  conclusion,
  url: "https://example.test/run",
});

test("workflow dispatch runs in the fork, from its default branch", async () => {
  const { state, client } = fakeGitHub();
  const run = await new ClaudeWorkflowAdapter(client, () => "id1").dispatch(task);
  assert.deepEqual(state.started, [
    {
      owner: "me",
      repo: "app",
      workflow: FIX_WORKFLOW,
      ref: "main",
      inputs: { branch: "fix/total", instruction: "fix the failing test", request_id: "id1" },
    },
  ]);
  assert.deepEqual(state.comments, []);
  assert.deepEqual(run, { adapter: "claude-workflow", runId: "id1", head: task.head, beforeSha: "aaa" });
});

test("workflow dispatch refuses the default branch", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new ClaudeWorkflowAdapter(client, () => "id1");
  await assert.rejects(
    () => adapter.dispatch({ ...task, head: { ...task.head, branch: "main" } }),
    /default branch/,
  );
  assert.deepEqual(state.started, []);
});

test("both adapters reject an empty instruction", async () => {
  const { state, client } = fakeGitHub();
  for (const adapter of [new ClaudeWorkflowAdapter(client, () => "x"), new ClaudeCommentAdapter(client)]) {
    await assert.rejects(() => adapter.dispatch({ ...task, instruction: "  " }), /must not be empty/);
  }
  assert.deepEqual([state.started, state.comments], [[], []]);
});

test("workflow status follows the run and looks it up by title", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new ClaudeWorkflowAdapter(client, () => "id1");
  const run = await adapter.dispatch(task);
  assert.equal((await adapter.status(run)).state, "queued");
  state.run = { status: "in_progress", conclusion: null, url: "u" };
  assert.equal((await adapter.status(run)).state, "running");
  state.run = done("failure");
  assert.equal((await adapter.status(run)).state, "failed");
  assert.deepEqual(state.queries[0], { owner: "me", repo: "app", workflow: FIX_WORKFLOW, title: "PRPocket id1" });
});

test("a successful run counts as pushed only when a new commit arrived", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new ClaudeWorkflowAdapter(client, () => "id1");
  const run = await adapter.dispatch(task);
  state.run = done("success");
  const missing = await adapter.status(run);
  assert.equal(missing.state, "failed");
  assert.match(missing.state === "failed" ? missing.reason : "", /no new commit/);
  state.sha = "bbb";
  assert.deepEqual(await adapter.status(run), {
    state: "pushed",
    commitSha: "bbb",
    url: "https://example.test/run",
  });
});

test("comment adapter posts @claude on the upstream PR and never claims a push", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new ClaudeCommentAdapter(client);
  const run = await adapter.dispatch(task);
  assert.deepEqual(state.comments, [{ pr: task.pr, body: "@claude fix the failing test" }]);
  state.sha = "bbb";
  assert.equal((await adapter.status(run)).state, "unknown");
});

test("the workflow template matches the adapter and keeps its safeguards", () => {
  const yml = readFileSync(new URL(`../templates/${FIX_WORKFLOW}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(yml.includes(`run-name: ${runTitle("${{ inputs.request_id }}")}`));
  for (const input of ["branch", "instruction", "request_id"]) {
    assert.match(yml, new RegExp(`^      ${input}:$`, "m"));
  }
  // Without this, the read-only workflow token overrides Claude's and the push fails.
  assert.match(yml, /^          persist-credentials: false$/m);
  assert.match(yml, /^      contents: read/m);
  assert.match(yml, /inputs\.branch == github\.event\.repository\.default_branch/);
});
