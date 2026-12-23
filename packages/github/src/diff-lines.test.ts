import { test } from "node:test";
import assert from "node:assert/strict";
import { linesOf } from "./diff-lines.ts";

test("only lines the patch shows can be commented on, each on its own side", () => {
  const lines = linesOf("@@ -3,3 +5,3 @@ fn()\n a\n-b\n+c\n d\n\\ No newline at end of file\n@@ -20 +22,2 @@\n x\n+@@ -1 +1 @@");
  assert.deepEqual([...lines], ["LEFT:3", "RIGHT:5", "LEFT:4", "RIGHT:6", "LEFT:5", "RIGHT:7", "LEFT:20", "RIGHT:22", "RIGHT:23"]);
});

test("a new file has no left side", () => {
  assert.deepEqual([...linesOf("@@ -0,0 +1,2 @@\n+a\n+")], ["RIGHT:1", "RIGHT:2"]);
});
