import assert from "node:assert/strict";
import { test } from "node:test";
import { type Annotation, errorsIn, logBeforeError } from "./failures.ts";

const note = (message: string, more: Partial<Annotation> = {}): Annotation => ({ level: "failure", path: "a.spec.ts", line: 7, message, ...more });

test("keeps each error once and drops the exit code", () => {
  const text = errorsIn([
    note("Process completed with exit code 1.", { path: ".github" }), note("1 failed", { level: "notice" }),
    note("  1) opens the inbox\n\n  Retry #1\n  Error: \u001b[31mnot found\u001b[0m"), note("  1) opens the inbox\n\n  Error: not found"),
  ]);
  assert.equal(text, "a.spec.ts:7\n1) opens the inbox\n\n  Retry #1\n  Error: not found");
  assert.equal(errorsIn([note("Process completed with exit code 1.")]), null);
});

test("takes the log up to its first error", () => {
  const at = "2026-12-20T20:22:18.1234567Z ";
  const log = [`${at}##[group]Run npm test`, `${at}npm test`, `${at}\u001b[31mexpected 2, got 3\u001b[39m`, `${at}##[error]Process completed with exit code 1.`, `${at}Cleaning up`].join("\r\n");
  assert.equal(logBeforeError(log), "npm test\nexpected 2, got 3\n##[error]Process completed with exit code 1.");
  assert.ok(logBeforeError("x\n".repeat(9_000))!.length <= 3_500);
});
