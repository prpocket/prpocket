import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENT_IDS, AGENTS as SERVER, TAKES_AGENT } from "../../../packages/agents/src/agents.ts";
import { AGENT_LIST, AGENTS, agentOf, readAgent, readyAgents, rivalOf, setupFor } from "./agents.ts";
import { ease, type Glow, glowImage } from "./glow.ts";
import { onlyAnswered, runLabel, saidOf } from "./inbox/logic.ts";
import { badKey, modelHint } from "./inbox/models.ts";
import { httpPrSource } from "./inbox/http.ts";
import type { SetupReport } from "./inbox/types.ts";

test("the app and the server know the same agents, by the same names and secrets", () => {
  assert.deepEqual(AGENT_LIST.map((a) => a.id), AGENT_IDS);
  for (const id of AGENT_IDS) {
    assert.equal(AGENTS[id].name, SERVER[id].name);
    assert.ok(SERVER[id].secrets.includes(AGENTS[id].secret));
  }
});

test("a stored choice that isn't known counts as none", () => {
  assert.deepEqual([readAgent("codex"), readAgent("gpt"), readAgent(null)], ["codex", null, null]);
  assert.equal(agentOf(undefined).id, "claude");
});

const setup = (more: Partial<SetupReport> = {}): SetupReport => ({
  ready: true, version: TAKES_AGENT, agents: ["claude"], checks: [{ id: "workflow-file", status: "ok", message: "" }, { id: "secret", status: "ok", message: "" }], ...more,
});

test("a repository is ready for an agent once its key is there and the workflow knows it", () => {
  const state = (s: SetupReport, id: "claude" | "codex" | "gemini") => {
    const { ready, outdated, checks } = setupFor(s, id);
    return [ready, outdated ?? false, checks.find((c) => c.id === "secret")?.status];
  };
  assert.deepEqual(state(setup(), "claude"), [true, false, "ok"]);
  assert.deepEqual(readyAgents(setup({ agents: ["claude", "gemini"] })).map((a) => a.id), ["claude", "gemini"]);
  assert.deepEqual(readyAgents(undefined), []);
  assert.deepEqual(state(setup(), "codex"), [false, false, "missing"]);
  assert.deepEqual(state(setup({ ready: false, agents: ["codex"] }), "codex"), [true, false, "ok"]);
  assert.deepEqual(state(setup({ agents: ["codex"], version: 7 }), "codex"), [false, true, "ok"]);
  // An older backend says neither.
  assert.deepEqual(state(setup({ agents: undefined, version: undefined }), "gemini"), [false, true, "unknown"]);
  assert.equal(setupFor(setup({ agents: ["gemini"], checks: [{ id: "actions", status: "missing", message: "" }] }), "gemini").ready, false);
});

test("another try is offered to a different AI that is ready there", () => {
  const all = setup({ agents: ["claude", "codex", "gemini"] });
  assert.equal(rivalOf("claude", "claude", all), "codex");
  assert.equal(rivalOf("claude", "gemini", all), "gemini", "the user's own goes first");
  assert.equal(rivalOf("codex", "codex", all), "claude");
  assert.equal(rivalOf("claude", "claude", setup()), "claude", "no other has a key");
  assert.equal(rivalOf("codex", "codex", setup()), "claude");
  assert.equal(rivalOf("claude", "claude", undefined), "claude", "not known yet");
});

test("a run is told about by whoever did it", () => {
  assert.equal(runLabel({ state: "running", mode: "change", agent: "codex" }), "Codex is working");
  assert.equal(runLabel({ state: "running", mode: "ask", agent: "gemini" }), "Gemini is reading the code");
  assert.equal(runLabel({ state: "running", mode: "ask", references: 1 }), "Claude is looking at your picture");
  assert.equal(runLabel({ state: "running", mode: "change", stages: [{ label: "Checking the result", state: "done" }] }), "Claude is finishing up");
  assert.equal(runLabel({ state: "running", mode: "change", stages: [] }), "Claude is working");
  assert.equal(runLabel({ state: "staged", mode: "change" }), "Claude's change is ready");
  const during = (label: string, state: "running" | "failed") => runLabel({ state: "running", mode: "ask", stages: [{ label: "Starting a machine", state: "done" }, { label, state }] });
  assert.deepEqual([during("Getting your code", "running"), during("Reading the code", "running"), during("Reading the code", "failed")], ["Claude is getting ready", "Claude is reading the code", "Claude ran into a problem"]);
  assert.equal(saidOf("Gemini said: It can't be done."), "It can't be done.");
  assert.equal(saidOf("The run failed."), null);
  assert.equal(onlyAnswered({ state: "failed", mode: "change", instruction: "Why is this here?", reason: "Codex said: Because of X." }), true);
  assert.equal(badKey({ agent: "codex", reason: "The key saved as OPENAI_API_KEY is wrong" }), true);
  assert.equal(badKey({ reason: "The key saved as OPENAI_API_KEY is wrong" }), false);
});

test("the hints say what a choice costs with this agent", () => {
  assert.match(modelHint("faster", AGENTS.codex), /OpenAI credit/);
  assert.match(modelHint("stronger", AGENTS.gemini), /free key doesn't include it/);
  assert.equal(modelHint("automatic", AGENTS.claude), "Claude's usual model for your account.");
});

test("the server hears about the agent, except when it is Claude", async () => {
  const asked: [string, unknown][] = [];
  const source = (agent: "claude" | "codex") => httpPrSource({
    supabaseUrl: "https://x", getToken: async () => "t", agent: () => agent,
    fetch: (async (url: string, init: RequestInit) => {
      asked.push([url.replace("https://x/functions/v1", ""), init.body ? JSON.parse(init.body as string).agent : undefined]);
      return Response.json(init.method === "GET" ? { threads: [], checks: [] } : { id: "r", state: "queued" });
    }) as typeof fetch,
  });
  for (const agent of ["claude", "codex"] as const) {
    await source(agent).get("a");
    await source(agent).startRun("a", "Fix it", "k");
  }
  assert.deepEqual(asked, [["/prs/a", undefined], ["/prs/a/runs", undefined], ["/prs/a?agent=codex", undefined], ["/prs/a/runs", "codex"]]);
});

test("another try names its own AI, whichever one the user chose", async () => {
  const sent: unknown[] = [];
  const source = httpPrSource({
    supabaseUrl: "https://x", getToken: async () => "t", agent: () => "codex",
    fetch: (async (_url: string, init: RequestInit) => {
      sent.push(JSON.parse(init.body as string).agent);
      return Response.json({ id: "r", state: "queued" });
    }) as typeof fetch,
  });
  for (const agent of ["gemini", "claude", undefined] as const) await source.startRun("a", "Fix it", "k", { another: true, agent });
  assert.deepEqual(sent, ["gemini", undefined, "codex"]);
});

test("the glow goes from one colour to the other without a jump", () => {
  const from: Glow = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const to: Glow = [[200, 100, 50, 0.4], [10, 20, 30, 0.2], [1, 2, 3, 0.1]];
  assert.match(glowImage(from, to, 0), /^radial-gradient\(circle at 12% -4%, rgba\(0,0,0,0\.000\)/);
  assert.match(glowImage(from, to, 1), /rgba\(200,100,50,0\.400\).*rgba\(10,20,30,0\.200\).*rgba\(1,2,3,0\.100\)/);
  const steps = Array.from({ length: 37 }, (_, i) => ease(i / 36));
  assert.deepEqual([steps[0], steps[36]], [0, 1]);
  for (let i = 1; i < steps.length; i++) assert.ok(steps[i] > steps[i - 1] && steps[i] - steps[i - 1] < 0.05);
});
