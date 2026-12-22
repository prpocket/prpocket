import { test } from "node:test";
import assert from "node:assert/strict";
import { findLabels, labelChange, labelColor } from "./labels.ts";

const all = [{ name: "bug", color: "ff0000" }, { name: "good first issue", color: "00ff00", description: "For newcomers" }, { name: "ui", color: "x" }];

test("only changes are sent", () => {
  assert.deepEqual(labelChange(["bug", "ui"], new Set(["ui", "docs"])), { add: ["docs"], remove: ["bug"] });
  assert.deepEqual(labelChange(["bug"], new Set(["bug"])), { add: [], remove: [] });
});

test("search looks at names and descriptions, and what it has comes first", () => {
  assert.deepEqual(findLabels(all, ["ui"], "").map((l) => l.name), ["ui", "bug", "good first issue"]);
  assert.deepEqual(findLabels(all, [], "NEW good").map((l) => l.name), ["good first issue"]);
  assert.deepEqual(findLabels(all, [], "nothing"), []);
});

test("a broken color falls back", () => {
  assert.deepEqual([labelColor("a2EEef", "grey"), labelColor("red", "grey")], ["#a2EEef", "grey"]);
});
