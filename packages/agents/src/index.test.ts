import { test } from "node:test";
import assert from "node:assert/strict";
import { ClaudeAdapter, type PrRef } from "./index.ts";

const pr: PrRef = { owner: "o", repo: "r", number: 7 };

test("dispatch posts an @claude comment and returns its id", async () => {
  const posted: string[] = [];
  const adapter = new ClaudeAdapter(async (_pr, body) => {
    posted.push(body);
    return { id: "c1", url: "https://example.test/c1" };
  });
  const result = await adapter.dispatch(pr, "  fix the failing test ");
  assert.deepEqual(posted, ["@claude fix the failing test"]);
  assert.equal(result.runId, "c1");
});

test("dispatch rejects an empty instruction", async () => {
  const adapter = new ClaudeAdapter(async () => ({ id: "x", url: "" }));
  await assert.rejects(() => adapter.dispatch(pr, "   "), /must not be empty/);
});
