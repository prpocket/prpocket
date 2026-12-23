import assert from "node:assert/strict";
import { test } from "node:test";
import { type Annotation, errorsIn, isPreparing, logBeforeError, outsideCause } from "./failures.ts";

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

const EXIT = "##[error]Process completed with exit code 1.";
const REFUSED = [
  "> openapi-generator-cli generate -i api.yaml", "Download 7.14.0 ...", 'Download failed, because of: "Request failed with status code 429"', "Response:",
  "server cloudflare", "Your ip has exceeded rate limits.", `(()=>{"use strict";${"var e=[];".repeat(2_000)}`,
  "Error: Error: Unable to access jarfile versions/7.14.0.jar", EXIT,
].join("\n");

test("a crash that prints a whole file leaves room for what came before", () => {
  assert.match(logBeforeError(REFUSED)!, /status code 429/);
});

test("knows a failure that was not the code, and only when the log clearly says so", () => {
  const log = (...lines: string[]) => [...lines, EXIT].join("\n");
  assert.match(outsideCause(REFUSED)!, /too many requests/);
  assert.match(outsideCause(log("npm error code ECONNRESET", "npm error network request to https://registry.npmjs.org/x failed"))!, /connection/);
  assert.match(outsideCause(log("curl: (22) The requested URL returned error: 503 Service Unavailable"))!, /had a problem/);
  assert.match(outsideCause("The hosted runner lost communication with the server.")!, /machine/);
  for (const [name, text] of Object.entries({
    "a test about limits": log("FAIL src/api.test.ts", "Request failed with status code 429"),
    "a failed test after a slow download": log("Download took long: ETIMEDOUT", "Tests: 1 failed, 20 passed"),
    "a type error": log("npm install", "src/a.ts(1,2): error TS2322: no", "ECONNRESET"),
    "a warning that was tried again": log("npm warn fetch ETIMEDOUT, retrying", "something else broke"),
    "the app's own server": log("starting the app", "connect ECONNRESET 127.0.0.1:3000", "exit"),
    "after the error": [EXIT, "Download failed with status code 429"].join("\n"),
    nothing: log("it broke"),
  })) assert.equal(outsideCause(text), null, name);
});

test("tells getting ready from running the code", () => {
  for (const step of ["Set up job", "Run actions/checkout@v4", "Checkout source code", "Setup Node.js", "Setup Java 17", "Set up Python 3.12"]) assert.ok(isPreparing(step), step);
  for (const step of ["Build project", "Install dependencies", "Run npm test", "Setup database and test", "Check out our tests!"]) assert.ok(!isPreparing(step), step);
});
