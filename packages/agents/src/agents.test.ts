import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENT_IDS, AGENTS, explainFailure, isAgent } from "./agents.ts";
import { WorkflowAdapter, type GitHubClient } from "./index.ts";
import { checkForkSetup, missingFor, readyFor } from "./setup.ts";
import { failureReason, type JobStep, stagesOf } from "./stages.ts";
import { detectTools, fixWorkflow, WORKFLOW_VERSION } from "./workflow.ts";

const npm = detectTools(["package-lock.json"], JSON.stringify({ scripts: { test: "jest" } }));
const file = fixWorkflow(npm);
const setupWith = (secrets: string[] | null, text = file) =>
  checkForkSetup({ getFile: async () => text, getWorkflowState: async () => "active", listSecretNames: async () => secrets }, "me", "app");

/** One job of the workflow, from its name to the next one. */
const job = (name: string): string => file.slice(file.indexOf(`\n  ${name}:\n`)).slice(1).split(/\n {2}(?=[a-z]+:\n|# )/)[0];

test("only known agents count", () => {
  assert.deepEqual(AGENT_IDS, ["claude", "codex", "gemini"]);
  assert.equal(isAgent("codex"), true);
  assert.equal(isAgent("toString"), false);
  assert.equal(isAgent(undefined), false);
});

test("each agent is ready with its own key, and only on a workflow that knows it", async () => {
  const codex = await setupWith(["OPENAI_API_KEY"]);
  assert.deepEqual([codex.agents, codex.ready], [["codex"], false]);
  assert.deepEqual(AGENT_IDS.map((id) => readyFor(codex, id)), [false, true, false]);
  assert.equal(missingFor(codex, "gemini"), "Save GEMINI_API_KEY as an Actions secret on your fork.");

  const old = await setupWith(["OPENAI_API_KEY", "ANTHROPIC_API_KEY"], file.replace(WORKFLOW_VERSION, "prpocket-workflow: 7"));
  assert.deepEqual(AGENT_IDS.map((id) => readyFor(old, id)), [true, false, false]);
  assert.match(missingFor(old, "codex"), /newer PRPocket workflow/);

  const unknown = await setupWith(null);
  assert.equal(unknown.agents, undefined);
  assert.equal(readyFor(unknown, "codex"), false);
  assert.match(missingFor(unknown, "codex"), /Install the PRPocket GitHub App/);
});

test("the agent is only named when it is not Claude, because older workflows refuse the input", async () => {
  const sent: Record<string, string>[] = [];
  const github = {
    getDefaultBranch: async () => "main", getBranchSha: async () => "a".repeat(40),
    startWorkflow: async (r: { inputs: Record<string, string> }) => void sent.push(r.inputs),
    findWorkflowRun: async () => ({ id: 1, status: "completed", conclusion: "failure", url: "u" }),
    cancelRun: async () => undefined, getRunSteps: async () => [], getRunError: async () => null, getRunNote: async () => "It can't be done.",
  } as unknown as GitHubClient;
  const task = { pr: { owner: "o", repo: "r", number: 1 }, head: { owner: "me", repo: "r", branch: "b" }, instruction: "Fix it" };
  await new WorkflowAdapter(github, () => "id").dispatch(task);
  const adapter = new WorkflowAdapter(github, () => "id", "gemini");
  const handle = await adapter.dispatch(task);
  assert.deepEqual(sent.map((i) => i.agent), [undefined, "gemini"]);
  assert.deepEqual([handle.adapter, handle.agent], ["gemini-workflow", "gemini"]);
  const status = await adapter.status(handle);
  assert.equal(status.state === "failed" && status.reason, "Gemini said: It can't be done.");
});

test("in the workflow, the job with the AI can't write and the job that writes has no AI and no key", () => {
  assert.match(job("work"), /permissions:\n {6}contents: read\n/);
  assert.doesNotMatch(job("work"), /contents: write/);
  assert.match(job("save"), /contents: write/);
  assert.doesNotMatch(job("save"), /secrets\.|codex-action|gemini-cli|npm /);
  assert.doesNotMatch(job("fix"), /OPENAI|GEMINI/);
});

test("only the step that fetches pictures can prove which run this is, and reading someone else's PR never can", () => {
  const projects = [detectTools(["mvnw", "pom.xml"], null), detectTools(["yarn.lock"], '{"scripts":{"test":"jest"}}')];
  for (const tools of projects) {
    const work = /^  work:$([\s\S]*?)^  save:$/m.exec(fixWorkflow(tools))![1];
    // Installing runs the project's own scripts, and an AI may run commands. The action for Codex takes these away itself.
    const running = work.split("\n      - ").filter((s) => /^name: (Install dependencies|Run Gemini)\r?\n/.test(s));
    assert.equal(running.length, 2);
    for (const step of running) assert.match(step, /run: \|\n\s+unset ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL\n/);
  }
  // Claude's job installs in the background and checks with a script. Both run the project's code.
  const none = "unset ACTIONS_ID_TOKEN_REQUEST_TOKEN ACTIONS_ID_TOKEN_REQUEST_URL";
  assert.ok(job("fix").includes(`nohup bash -c '${none}; (npm ci)`));
  assert.ok(job("fix").includes(`${none}\n          npm test\n`));
  assert.doesNotMatch(job("read"), /references|id-token/);
  assert.doesNotMatch(job("save"), /references|id-token/);
});

test("nobody can change a pull request of someone else's by asking for a change", () => {
  const read = job("read");
  assert.match(read, /permission-profile: ":read-only"/);
  assert.match(read, /READS: "true"/);
  assert.doesNotMatch(read, /write_file|run_shell_command|contents: write|:workspace/);
});

test("the stages go on in the second job", () => {
  const step = (name: string, conclusion: string | null = "success"): JobStep => ({ name, status: conclusion ? "completed" : "in_progress", conclusion, startedAt: "2027-01-01T00:00:00Z", completedAt: conclusion && "2027-01-01T00:00:10Z" });
  const names = [...job("work").matchAll(/^ {6}- (?:name|uses): (.+)$/gm)].map((m) => (m[1].includes("@") ? `Run ${m[1]}` : m[1]));
  const steps = [step("Set up job"), ...names.map((n) => step(n)), step("Save the change on a clean copy"), step("Check that the change reached the staging branch", null)];
  assert.deepEqual(stagesOf(steps).map((s) => [s.label, s.state]), [
    ["Starting a machine", "done"], ["Getting your code", "done"], ["Preparing the project", "done"], ["Making the change", "done"], ["Checking the result", "running"],
  ]);
  assert.match(failureReason("failure", [step("Run openai/codex-action@v1", "failure")], "Codex"), /^Codex stopped with an error/);
});

test("a refused key says which one to replace", () => {
  assert.match(explainFailure("gemini", "Gemini said: API key not valid. Please pass a valid API key."), new RegExp(AGENTS.gemini.secrets[0]));
  assert.match(explainFailure("gemini", "Gemini said: You exceeded your current quota"), /limit/);
  assert.match(explainFailure("codex", failureReason("failure", [{ name: "Run openai/codex-action@v1", status: "completed", conclusion: "failure", startedAt: null, completedAt: null }], "Codex")), /OPENAI_API_KEY/);
  // All that a workflow made earlier passes on when Google answers with JSON.
  assert.match(explainFailure("gemini", "Gemini said: {\\"), /GEMINI_API_KEY/);
  assert.match(explainFailure("gemini", "Gemini said: Operation cancelled."), /25 minutes/);
  assert.match(explainFailure("gemini", "Gemini said: models/x is not found for API version v1beta"), /Automatic/);
  assert.equal(explainFailure("gemini", "Gemini said: SUMMARY: the model not used is gone"), "Gemini said: SUMMARY: the model not used is gone");
  assert.equal(explainFailure("codex", "Codex said: The task is unclear."), "Codex said: The task is unclear.");
});

test("an older workflow without the Claude GitHub App says what to do", () => {
  const logged = "Action failed with error: Claude Code is not installed on this repository. Please install the Claude Code GitHub App at https://github.com/apps/claude";
  const reason = failureReason("failure", [{ name: "Run anthropics/claude-code-action@v1", status: "completed", conclusion: "failure", startedAt: null, completedAt: null }], "Claude", { logged, ask: true });
  assert.match(explainFailure("claude", reason), /Update the workflow on the setup page/);
});
