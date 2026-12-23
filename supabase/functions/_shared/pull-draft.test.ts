import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "./errors.ts";
import { describe, draftPull, fillTemplate } from "./pull-draft.ts";

const ID = "44444444-4444-4444-8444-444444444444";
const branch = { owner: "me", repo: "app", branch: "issue-12-dark-mode", baseSha: "d1" };

function world(more: object = {}, template: string | null = null) {
  const row = { id: ID, owner: "up", repo: "app", number: 12, title: "Dark mode", url: "https://github.com/up/app/issues/12", branch, ...more };
  const run = { state: "confirmed", mode: "change", createdAt: 0, note: "SUMMARY: Adds it.\nDONE: The switch\nDONE: A test\nTESTS: passed - npm test" };
  const deps = {
    store: { get: async (user: string) => (user === "u" ? row : null) },
    runs: { latestFor: async () => run },
    github: async () => ({
      getDefaultBranch: async () => "dev",
      findGuides: async () => ({ guide: null, template: template === null ? null : { owner: "up", repo: ".github", path: "T.md", url: "u" } }),
      getFile: async (owner: string, repo: string) => (assert.deepEqual([owner, repo], ["up", ".github"]), template),
    }),
  };
  return { run, draft: (user = "u") => draftPull(deps as never, { id: user, login: "me" }, ID) };
}

test("starts from the project's template, with the issue filled in", async () => {
  const { draft } = world({}, "## What\n\nFixes #(issue)\n");
  assert.deepEqual(await draft(), { title: "Dark mode", body: "## What\n\nFixes #12", template: true, url: "https://github.com/up/app/compare/dev...me:issue-12-dark-mode" });
});

test("without a template it starts from what Claude pushed", async () => {
  const { run, draft } = world();
  assert.equal((await draft()).body, "Adds it.\n\n- The switch\n- A test\n\nTests pass: npm test\n\nFixes #12");
  run.state = "failed";
  assert.equal((await draft()).body, "Fixes #12", "a change that was not pushed says nothing about the branch");
});

test("a ticket keeps its key in the title and is linked, not closed", async () => {
  const { draft } = world({ number: null, ticket: "notes.atlassian.net/WEB-12", url: "https://notes.atlassian.net/browse/WEB-12" }, "Fixes #\n");
  const { title, body } = await draft();
  assert.deepEqual([title, body], ["WEB-12: Dark mode", "Fixes #\n\nhttps://notes.atlassian.net/browse/WEB-12"]);
});

test("nothing without a branch, and nothing of someone else's", async () => {
  await assert.rejects(world({ branch: null }).draft(), (e) => e instanceof ApiError && e.code === "invalid_request");
  await assert.rejects(world().draft("other"), (e) => e instanceof ApiError && e.code === "not_found");
});

test("the number goes where the project wants it, but not into a hidden note", () => {
  const fill = (text: string) => fillTemplate(text, "Fixes #12");
  assert.equal(fill("Closes: #<number>\r\nMore"), "Closes: #12\nMore");
  assert.equal(fill("Resolves #\n- [ ] Tests"), "Resolves #12\n- [ ] Tests");
  assert.equal(fill("<!-- write Fixes #issue -->\nText"), "<!-- write Fixes #issue -->\nText\n\nFixes #12");
  assert.equal(fill("See #issue"), "See #issue\n\nFixes #12");
  assert.equal(fill("Like Fixes #99"), "Like Fixes #99\n\nFixes #12", "an example is left alone");
});

test("one finished item only repeats the summary", () => {
  assert.equal(describe({ summary: "Adds it.", items: [{ status: "done", text: "Added it" }], unsure: [], tests: { result: "failed" } }, "Fixes #1"), "Adds it.\n\nFixes #1");
});
