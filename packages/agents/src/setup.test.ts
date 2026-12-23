import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkForkSetup, type ForkInspector } from "./setup.ts";

const template = readFileSync(new URL("../templates/prpocket-fix.yml", import.meta.url), "utf8");

const inspector = (o: { file?: string | null; state?: string | null; secrets?: string[] | null }): ForkInspector => ({
  getFile: async () => (o.file === undefined ? template : o.file),
  getWorkflowState: async () => (o.state === undefined ? "active" : o.state),
  listSecretNames: async () => (o.secrets === undefined ? ["CLAUDE_CODE_OAUTH_TOKEN"] : o.secrets),
});

const statuses = async (o: Parameters<typeof inspector>[0]) => {
  const report = await checkForkSetup(inspector(o), "me", "app");
  return { ready: report.ready, ...Object.fromEntries(report.checks.map((c) => [c.id, c.status])) };
};

test("a fork set up with the shipped template is ready", async () => {
  assert.deepEqual(await statuses({}), {
    ready: true,
    "app-access": "ok",
    "workflow-file": "ok",
    "workflow-version": "ok",
    actions: "ok",
    secret: "ok",
    "claude-app": "unknown",
  });
});

test("an edited test command and Windows line endings are still current", async () => {
  const edited = template.replaceAll("npm test", "yarn test").replace(/\r?\n/g, "\r\n");
  assert.equal((await statuses({ file: edited }))["workflow-version"], "ok");
});

test("a missing workflow stops at the file check", async () => {
  assert.deepEqual(await statuses({ file: null, state: null }), {
    ready: false,
    "app-access": "ok",
    "workflow-file": "missing",
    secret: "ok",
    "claude-app": "unknown",
  });
});

test("an old workflow that pushes to the PR branch is out of date", async () => {
  const old = template.replace(/^.*git switch -c .*$/m, "");
  const result = await statuses({ file: old });
  assert.equal(result["workflow-version"], "missing");
  assert.equal(result.ready, false);
});

test("says which version a copy is", async () => {
  const report = (file: string) => checkForkSetup(inspector({ file }), "me", "app");
  const old = await report(template.replace(/^# prpocket-workflow: \d+/, "# prpocket-workflow: 6"));
  assert.deepEqual([old.version, old.outdated, old.ready], [6, true, true]);
  assert.equal((await report(template.replace(/^#.*\r?\n/, ""))).version, 0);
});

test("disabled Actions and a missing secret are reported", async () => {
  const result = await statuses({ state: "disabled_fork", secrets: ["OTHER"] });
  assert.equal(result.actions, "missing");
  assert.equal(result.secret, "missing");
});

test("secrets that cannot be listed mean our app is not installed", async () => {
  const result = await statuses({ secrets: null });
  assert.equal(result.secret, "unknown");
  assert.equal(result["app-access"], "missing");
  assert.equal(result.ready, false);
});
