import assert from "node:assert/strict";
import { test } from "node:test";

import { openAddress, writeInstruction, writtenText } from "./pull-text.ts";

const asked = writeInstruction({ title: "WEB-12: Dark mode", body: "Fixes #12", template: true });

test("asks for the text only, in the project's template", () => {
  assert.match(asked, /starting with "WEB-12:"/);
  assert.match(asked, /The template:\nFixes #12$/);
  assert.ok(!writeInstruction({ title: "Dark mode", body: "", template: false }).includes("starting with"));
});

test("reads Claude's title and description, however they are wrapped", () => {
  const read = (answer: string) => writtenText({ instruction: asked, answer });
  const text = { title: "Add dark mode", body: "## What\n\nFixes #12" };
  for (const answer of ["Title: Add dark mode\n\n## What\n\nFixes #12", "**Title:** Add dark mode\n\n## What\n\nFixes #12\n", "```markdown\nTitle: Add dark mode\n\n## What\n\nFixes #12\n```"]) assert.deepEqual(read(answer), text, answer);
  assert.deepEqual(read("## What"), { title: "", body: "## What" });
  assert.equal(writtenText({ instruction: "Why?", answer: "Title: x" }), null);
});

test("a description too long for an address stays behind", () => {
  const url = "https://github.com/up/app/compare/dev...me:x";
  assert.deepEqual(openAddress(url, { title: " A & B ", body: "Fixes #12" }), { url: `${url}?expand=1&title=A+%26+B&body=Fixes+%2312`, fits: true });
  assert.deepEqual(openAddress(url, { title: "A", body: "x".repeat(8_000) }), { url: `${url}?expand=1&title=A`, fits: false });
});
