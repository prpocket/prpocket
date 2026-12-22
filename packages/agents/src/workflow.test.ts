import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { detectTools, fixWorkflow } from "./workflow.ts";
import { checkForkSetup } from "./setup.ts";

const pkg = (scripts: object) => JSON.stringify({ scripts });

test("the shipped template is the generated one for plain npm", () => {
  const url = new URL("../templates/prpocket-fix.yml", import.meta.url);
  const generated = fixWorkflow(detectTools(["package.json"], pkg({ test: "node --test" })));
  if (process.env.UPDATE_TEMPLATE) writeFileSync(url, generated);
  assert.equal(readFileSync(url, "utf8").replace(/\r\n/g, "\n"), generated);
});

test("tools are detected from the project's files", () => {
  const seen = (files: string[], json: string | null) => {
    const { kind, check, install } = detectTools(files, json);
    return [kind, check, install];
  };
  assert.deepEqual(seen(["package-lock.json", ".nvmrc"], pkg({ test: "jest", lint: "eslint" })), ["npm", "npm test", true]);
  assert.deepEqual(seen(["package-lock.json"], pkg({ lint: "eslint ." })), ["npm", "npm run lint", true]);
  assert.deepEqual(seen(["pnpm-lock.yaml"], pkg({ test: "vitest" })), ["pnpm", "pnpm test", true]);
  assert.deepEqual(seen([], pkg({ test: 'echo "Error: no test specified" && exit 1' })), ["npm", null, false]);
  assert.deepEqual(seen(["mvnw", "pom.xml"], null), ["maven", "./mvnw -B -q test", false]);
  assert.deepEqual(seen(["Cargo.toml"], "not json"), ["npm", null, false]);
  assert.deepEqual(seen(["Cargo.toml"], null), ["none", null, false]);
});

test("every generated workflow passes the setup check and allows only its own command", async () => {
  for (const tools of [
    detectTools(["package-lock.json", ".nvmrc"], pkg({ test: "jest" })),
    detectTools(["mvnw", "pom.xml"], null),
    detectTools([], null),
  ]) {
    const file = fixWorkflow(tools);
    const report = await checkForkSetup(
      { getFile: async () => file, getWorkflowState: async () => "active", listSecretNames: async () => ["ANTHROPIC_API_KEY"] },
      "me", "app",
    );
    assert.equal(report.ready, true);
    assert.equal(file.includes("undefined"), false);
    assert.equal(report.outdated, false);
    assert.equal(file.includes("Bash(bash /tmp/prpocket-check.sh)"), tools.install);
    assert.equal(file.includes("Bash(./mvnw -B -q test)"), tools.kind === "maven");
  }
});
