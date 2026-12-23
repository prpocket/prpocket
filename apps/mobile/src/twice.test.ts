import assert from "node:assert/strict";
import { test } from "node:test";

import { once } from "./twice.ts";

test("a double tap opens a page once, and going there again later works", () => {
  const opened: string[] = [];
  let time = 0;
  const open = once((to: { id: string }) => opened.push(to.id), () => time);
  open({ id: "a" });
  time = 200;
  open({ id: "a" });
  open({ id: "b" });
  open({ id: "a" });
  time = 2000;
  open({ id: "a" });
  assert.deepEqual(opened, ["a", "b", "a", "a"]);
});
