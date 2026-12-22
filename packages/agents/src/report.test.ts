import { test } from "node:test";
import assert from "node:assert/strict";
import { readReport, sayReport } from "./report.ts";

test("reads a labelled report", () => {
  const report = readReport(
    "SUMMARY: Renamed the button.\nDONE: Rename it — in save.ts\n**PARTLY:** Add tests — only one\nmore words\n- NOT DONE: Translate it — no Hindi file\nTESTS: not run — no test command\nUNSURE: The label may be too long.",
  );
  assert.deepEqual(report, {
    summary: "Renamed the button.",
    items: [
      { status: "done", text: "Rename it — in save.ts" },
      { status: "partly", text: "Add tests — only one\nmore words" },
      { status: "not_done", text: "Translate it — no Hindi file" },
    ],
    tests: { result: "not_run", note: "no test command" },
    unsure: ["The label may be too long."],
  });
});

test("Claude saving its own work is not reported as done, but a failure to is", () => {
  const items = (note: string) => readReport(note).items.map((i) => i.text);
  assert.deepEqual(items("DONE: Fix it\nDONE: Committed and pushed to `prpocket/fix-1` with `git push origin HEAD`."), ["Fix it"]);
  assert.deepEqual(items("DONE: Push notifications now open the run"), ["Push notifications now open the run"]);
  assert.equal(items("NOT DONE: Push to prpocket/fix-1 - it was refused").length, 1);
});

test("plain words, as older workflows send, become the summary", () => {
  assert.deepEqual(readReport("I fixed it.\n\nDone: all good."), { summary: "I fixed it.\n\nDone: all good.", items: [], unsure: [] });
  assert.equal(sayReport("I fixed it."), "I fixed it.");
});

test("empty lines count as nothing, and an unclear test result is not read as a pass", () => {
  const report = readReport("SUMMARY: x\nNOT DONE: none\nUNSURE: None.\nTESTS: 3 of 4 passed");
  assert.deepEqual([report.items, report.tests, report.unsure], [[], undefined, ["Tests: 3 of 4 passed"]]);
  assert.equal(readReport("TESTS: passed").tests?.result, "passed");
  assert.equal(sayReport("SUMMARY: Nothing changed.\nNOT DONE: Fix it — unclear"), "Nothing changed.\nNot done: Fix it — unclear");
});
