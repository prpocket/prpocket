import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CHECK_TITLE } from "./check.ts";
import {
  ClaudeCommentAdapter,
  WorkflowAdapter,
  FIX_WORKFLOW,
  runTitle,
  stagingBranchFor,
  type AgentTask,
  type GitHubClient,
  type HeadRef,
  type WorkflowRun,
} from "./index.ts";
import type { AgentId } from "./agents.ts";
import type { JobStep } from "./stages.ts";

const task: AgentTask = {
  pr: { owner: "upstream", repo: "app", number: 7 },
  head: { owner: "me", repo: "app", branch: "fix/total" },
  instruction: "  fix the failing test ",
};

function fakeGitHub() {
  const state = {
    branches: { "fix/total": "aaa" } as Record<string, string>,
    run: null as WorkflowRun | null,
    note: null as string | null,
    check: null as string | null,
    started: [] as unknown[],
    comments: [] as unknown[],
    queries: [] as unknown[],
    stopped: [] as number[],
    moves: [] as { head: HeadRef; sha: string }[],
  };
  const client: GitHubClient = {
    getDefaultBranch: async () => "main",
    getBranchSha: async (head) => state.branches[head.branch] ?? null,
    fastForwardBranch: async (head, sha) => {
      state.moves.push({ head, sha });
      state.branches[head.branch] = sha;
    },
    commitAsUser: async (_head, base, staged) => `own:${base}:${staged}`,
    postComment: async (pr, body) => {
      state.comments.push({ pr, body });
      return { id: "c1", url: "https://example.test/c1" };
    },
    startWorkflow: async (request) => void state.started.push(request),
    findWorkflowRun: async (query) => {
      state.queries.push(query);
      return state.run;
    },
    getRunNote: async (_owner, _repo, _id, title) => (title ? state.check : state.note),
    getRunError: async () => null,
    cancelRun: async (_owner, _repo, id) => void state.stopped.push(id),
    getRunSteps: async () => [],
  };
  return { state, client };
}

const done = (conclusion: string | null): WorkflowRun => ({
  id: 5,
  status: "completed",
  conclusion,
  url: "https://example.test/run",
});

test("a question with pictures may be about the pictures alone", async () => {
  const sent = async (more: object) => {
    const { state, client } = fakeGitHub();
    await new WorkflowAdapter(client, () => "id1").dispatch({ ...task, ...more });
    return (state.started[0] as { inputs: { instruction: string } }).inputs.instruction;
  };
  assert.match(await sent({ mode: "ask", references: 1 }), /^fix the failing test\n\nIf the pictures alone answer/);
  assert.equal(await sent({ mode: "ask" }), "fix the failing test");
  assert.equal(await sent({ references: 1 }), "fix the failing test");
});

test("Codex and Gemini are told where a question finds what changed", async () => {
  const sent = async (agent: AgentId, more: object = {}) => {
    const { state, client } = fakeGitHub();
    await new WorkflowAdapter(client, () => "id1", agent).dispatch({ ...task, mode: "ask", ...more });
    return (state.started[0] as { inputs: { instruction: string } }).inputs.instruction;
  };
  assert.match(await sent("gemini"), /^fix the failing test\n\nIf this asks .*open \.prpocket\/changes\.diff first/);
  assert.match(await sent("codex", { references: 1 }), /changes\.diff[\s\S]*If the pictures alone/);
  assert.equal(await sent("claude"), "fix the failing test");
  assert.equal(await sent("codex", { mode: "change" }), "fix the failing test");
});

test("Gemini is told what its CLI refuses, and gets a word with @ as it is", async () => {
  const sent = async (agent: AgentId, instruction: string, mode: "ask" | "change" = "change") => {
    const { state, client } = fakeGitHub();
    await new WorkflowAdapter(client, () => "id1", agent).dispatch({ ...task, mode, instruction });
    return (state.started[0] as { inputs: { instruction: string } }).inputs.instruction;
  };
  assert.match(await sent("gemini", "Add a test"), /^Add a test\n\nTwo limits here\.[\s\S]*exactly as written[\s\S]*pom\.xml/);
  // Its CLI would look for a file with "Test" in its name and attach it.
  const java = await sent("gemini", "Use @Test, not \\@Ignore, in a@b.example @ noon");
  assert.ok(java.startsWith('Use \\@Test, not \\@Ignore, in a\\@b.example @ noon\n\nWhere this says "\\@", read a plain "@".\n\nTwo limits'));
  assert.match(await sent("gemini", "What does @Test do?", "ask"), /^What does \\@Test do\?/);
  for (const agent of ["claude", "codex"] as const) assert.equal(await sent(agent, "Use @Test"), "Use @Test");

  const { state, client } = fakeGitHub();
  await new WorkflowAdapter(client, () => "id1", "gemini").read({ pr: task.pr, home: { owner: "me", repo: "app" }, sha: "c".repeat(40), instruction: "Is @Test right?" });
  assert.match((state.started[0] as { inputs: { instruction: string } }).inputs.instruction, /^Is \\@Test right\?/);
});

test("workflow dispatch runs in the fork, from its default branch", async () => {
  const { state, client } = fakeGitHub();
  const run = await new WorkflowAdapter(client, () => "id1").dispatch(task);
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
  assert.deepEqual(run, {
    adapter: "claude-workflow",
    runId: "id1",
    head: task.head,
    beforeSha: "aaa",
    stagingBranch: "prpocket/fix-id1",
  });
});

test("a chosen model is sent along, for changes and for reading", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1");
  await adapter.dispatch({ ...task, model: "stronger" });
  await adapter.read({ pr: task.pr, home: { owner: "me", repo: "app" }, sha: "c".repeat(40), instruction: "why?", model: "faster" });
  await adapter.read({ pr: task.pr, home: { owner: "me", repo: "app" }, sha: "c".repeat(40), instruction: "why?" });
  assert.deepEqual(state.started.map((s) => (s as { inputs: { model?: string } }).inputs.model), ["stronger", "faster", undefined]);
});

test("workflow dispatch refuses the default branch and missing branches", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1");
  await assert.rejects(() => adapter.dispatch({ ...task, head: { ...task.head, branch: "main" } }), /default branch/);
  await assert.rejects(() => adapter.dispatch({ ...task, head: { ...task.head, branch: "nope" } }), /does not exist/);
  assert.deepEqual(state.started, []);
});

test("both adapters reject an empty instruction", async () => {
  const { state, client } = fakeGitHub();
  for (const adapter of [new WorkflowAdapter(client, () => "x"), new ClaudeCommentAdapter(client)]) {
    await assert.rejects(() => adapter.dispatch({ ...task, instruction: "  " }), /must not be empty/);
  }
  assert.deepEqual([state.started, state.comments], [[], []]);
});

test("workflow status follows the run and looks it up by title", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1");
  const run = await adapter.dispatch(task);
  assert.equal((await adapter.status(run)).state, "queued");
  state.run = { id: 5, status: "in_progress", conclusion: null, url: "u" };
  assert.equal((await adapter.status(run)).state, "running");
  state.run = done("failure");
  const silent = await adapter.status(run);
  assert.match(silent.state === "failed" ? silent.reason : "", /did not say at which step/);
  state.note = "There is no such function.";
  const spoke = await adapter.status(run);
  assert.match(spoke.state === "failed" ? spoke.reason : "", /Claude said: There is no such function\./);
  assert.deepEqual(state.queries[0], { owner: "me", repo: "app", workflow: FIX_WORKFLOW, title: "PRPocket id1" });
});

test("a successful run counts as staged only when the staging branch has a new commit", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1");
  const run = await adapter.dispatch(task);
  state.run = done("success");
  for (const staged of [undefined, "aaa"]) {
    if (staged) state.branches["prpocket/fix-id1"] = staged;
    const result = await adapter.status(run);
    assert.equal(result.state, "failed");
    assert.match(result.state === "failed" ? result.reason : "", /no new commit/);
  }
  state.branches["prpocket/fix-id1"] = "bbb";
  assert.deepEqual(await adapter.status(run), { state: "staged", commitSha: "bbb", url: "https://example.test/run" });
  assert.equal(state.branches["fix/total"], "aaa", "the PR branch must not move before confirm");
});

test("the project's own check is only asked for on request, and its result comes with the change", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1", "gemini");
  const run = await adapter.dispatch({ ...task, check: true });
  const { instruction, ...inputs } = (state.started[0] as { inputs: Record<string, string> }).inputs;
  assert.match(instruction, /^fix the failing test\n/);
  assert.deepEqual(inputs, { branch: "fix/total", request_id: "id1", mode: "checked", agent: "gemini" });
  assert.deepEqual([run.check, run.mode, run.stagingBranch], [true, undefined, "prpocket/fix-id1"]);
  state.run = done("success");
  const sha = "b".repeat(40);
  state.branches["prpocket/fix-id1"] = sha;
  const checkOf = async () => ((await adapter.status(run)) as { check?: unknown }).check;
  assert.deepEqual(await checkOf(), { state: "not-run", reason: "unknown" });
  state.check = `failed ${sha}\n1 test failed`;
  assert.deepEqual(await checkOf(), { state: "failed", output: "1 test failed" });
  await assert.rejects(() => adapter.dispatch({ ...task, mode: "ask", check: true }), /no change to check/);
});

test("the project's check runs without a key, a secret or a way to write", () => {
  const yml = readFileSync(new URL(`../templates/${FIX_WORKFLOW}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const job = yml.slice(yml.indexOf("\n  check:\n"), yml.indexOf("\n  read:\n"));
  assert.match(job, /^    permissions:\n      contents: read\n    steps:$/m);
  assert.match(job, /inputs\.mode == 'checked'/);
  assert.match(job, /^          persist-credentials: false$/m);
  assert.ok(!/secrets\.|github\.token|id-token|uses: (?!actions\/)/.test(job));
  // Inputs reach the script as variables, never as part of its text.
  assert.ok(!job.slice(job.indexOf("        run: |")).includes("${{"));
  assert.ok(job.includes(`title=${CHECK_TITLE}::`));
});

test("confirm moves the PR branch to the staged work, in the user's own commit", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1");
  const run = await adapter.dispatch(task);
  await assert.rejects(() => adapter.confirm(run, "bbb"), /no staged commit/);
  state.branches["prpocket/fix-id1"] = "bbb";
  assert.deepEqual(await adapter.confirm(run, "bbb"), { commitSha: "own:aaa:bbb" });
  assert.deepEqual(state.moves, [{ head: task.head, sha: "own:aaa:bbb" }]);
});

test("confirm refuses when the PR branch moved while the agent worked", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1");
  const run = await adapter.dispatch(task);
  state.branches["prpocket/fix-id1"] = "bbb";
  state.branches["fix/total"] = "ccc";
  await assert.rejects(() => adapter.confirm(run, "bbb"), /branch changed/);
  assert.deepEqual(state.moves, []);
});

test("confirm refuses staged work the user has not reviewed", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1");
  const run = await adapter.dispatch(task);
  state.branches["prpocket/fix-id1"] = "ddd"; // moved after the user saw "bbb"
  await assert.rejects(() => adapter.confirm(run, "bbb"), /since you reviewed/);
  await assert.rejects(() => adapter.confirm(run, ""), /since you reviewed/);
  assert.deepEqual(state.moves, []);
});

test("comment adapter posts @claude on the upstream PR and never claims a result", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new ClaudeCommentAdapter(client);
  const run = await adapter.dispatch(task);
  assert.deepEqual(state.comments, [{ pr: task.pr, body: "@claude fix the failing test" }]);
  state.branches["fix/total"] = "bbb";
  assert.equal((await adapter.status(run)).state, "unknown");
  assert.equal(adapter.confirm, undefined);
});

test("the workflow template matches the adapter and keeps its safeguards", () => {
  const yml = readFileSync(new URL(`../templates/${FIX_WORKFLOW}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(yml.includes(`run-name: ${runTitle("${{ inputs.request_id }}")}`));
  for (const input of ["branch", "instruction", "request_id"]) {
    assert.match(yml, new RegExp(`^      ${input}:$`, "m"));
  }
  // Claude must work on the staging branch the adapter looks for, never on the PR branch.
  assert.ok(yml.includes(`git switch -c "${stagingBranchFor("${{ inputs.request_id }}")}"`));
  assert.ok(yml.includes(`BRANCH: ${stagingBranchFor("${{ inputs.request_id }}")}`));
  // Without this, the read-only workflow token overrides Claude's and the push fails.
  assert.match(yml, /^          persist-credentials: false$/m);
  assert.match(yml, /^      contents: read/m);
  assert.match(yml, /inputs\.branch == github\.event\.repository\.default_branch/);
});

test("a chosen model can only become one of two fixed arguments", () => {
  const yml = readFileSync(new URL(`../templates/${FIX_WORKFLOW}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.ok(yml.includes("type: choice\n        options: [automatic, faster, stronger]\n        default: automatic"));
  const all = yml.split("\n").filter((line) => line.includes("inputs.model"));
  const uses = all.filter((line) => line.includes("--model"));
  assert.equal(uses.length, 3, "a change, a question and reading");
  for (const line of uses) {
    assert.equal(line, "            ${{ inputs.model == 'faster' && '--model haiku' || inputs.model == 'stronger' && '--model opus' || '' }}");
  }
  // Codex and Gemini, for the user's own branch and for reading.
  const others = [
    "          effort: ${{ inputs.model == 'faster' && 'low' || inputs.model == 'stronger' && 'high' || '' }}",
    "          MODEL: ${{ inputs.model == 'faster' && 'flash-lite' || inputs.model == 'stronger' && 'pro' || 'flash' }}",
  ];
  assert.deepEqual(all.filter((line) => !line.includes("--model")), [...others, ...others]);
});

test("a change isn't assumed to have a pull request, and asks for the project's kind of commit message", () => {
  const yml = readFileSync(new URL(`../templates/${FIX_WORKFLOW}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const [fix] = yml.split(/^  read:$/m);
  assert.ok(!fix.includes("open pull request"));
  assert.match(fix, /commit message as the project's guide asks/);
  assert.match(fix, /Don't mention committing or pushing/);
});

test("Claude works with the workflow's own token, so a fork doesn't need the Claude GitHub App", () => {
  const yml = readFileSync(new URL(`../templates/${FIX_WORKFLOW}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const uses = yml.split("uses: anthropics/claude-code-action@v1").slice(1);
  assert.equal(uses.length, 3);
  for (const step of uses) assert.match(step.slice(0, 200), /github_token: \$\{\{ github\.token \}\}/);
  assert.match(yml, /^  fix:\n[\s\S]*?contents: write/m);
  assert.ok(!/github\.com\/apps\/claude/.test(yml));
});

test("reading a stranger's PR gives Claude no way to write, run code or reach the web", () => {
  const yml = readFileSync(new URL(`../templates/${FIX_WORKFLOW}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const [fix, read] = yml.split(/^  read:$/m) as [string, string];
  assert.ok(fix.includes("  fix:\n    if: inputs.pull == ''"));
  assert.ok(read.includes("    if: inputs.pull != ''"));
  // Read-only, and no id-token, which only the user's pictures need.
  assert.match(read, /^    permissions:\n      contents: read\n    steps:$/m);
  assert.ok(!read.includes("id-token"));
  assert.ok(read.includes("github_token: ${{ github.token }}"));
  assert.match(read, /^            --tools "Read,Grep,Glob"$/m);
  assert.match(read, /^            --permission-mode default$/m);
  assert.match(read, /^            --setting-sources user$/m);
  assert.match(read, /^            --strict-mcp-config$/m);
  assert.match(read, /--disallowedTools "Bash,Edit,Write,NotebookEdit,WebFetch,WebSearch,mcp__\*,/);
  assert.ok(!read.includes("--allowedTools"));
  const own = read.replace(/^.*npm install --prefix "\$RUNNER_TEMP\/gemini" --ignore-scripts .*@google\/gemini-cli@[\d.]+$/m, "");
  assert.ok(!/npm |pnpm|yarn|mvnw/.test(own), "nothing from the project is installed or run");
  // Inputs reach the script as variables, never as part of its text.
  const script = read.slice(read.indexOf("        run: |"), read.indexOf("      - uses:"));
  assert.ok(!script.includes("${{"));
});

test("a run doesn't start over while its second job waits for a machine", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter({ ...client, getRunSteps: async () => steps }, () => "id1");
  const run = await adapter.dispatch(task);
  state.run = { id: 5, status: "queued", conclusion: null, url: "u" };
  let steps: JobStep[] = [];
  assert.equal((await adapter.status(run)).state, "queued");
  steps = [{ name: "Run Gemini", status: "completed", conclusion: "success", startedAt: "2026-12-24T17:03:18Z", completedAt: "2026-12-24T17:10:25Z" }];
  assert.deepEqual(await adapter.status(run), { state: "running", url: "u", steps });
});

test("stops only what still runs", async () => {
  const { state, client } = fakeGitHub();
  const adapter = new WorkflowAdapter(client, () => "id1");
  const run = await adapter.dispatch(task);
  assert.equal(await adapter.stop(run), false);
  state.run = done("success");
  assert.equal(await adapter.stop(run), true);
  assert.deepEqual(state.stopped, []);
  state.run = { id: 7, status: "queued", conclusion: null, url: "u" };
  await adapter.stop(run);
  assert.deepEqual(state.stopped, [7]);
});
