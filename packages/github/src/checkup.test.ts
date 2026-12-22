import { test } from "node:test";
import assert from "node:assert/strict";
import { aiItem, asksForOneCommit, baseItem, conversationsItem, descriptionItem, issueItem, oneCommitItem, testsItem, titleItem, untestedFile } from "./checkup.ts";

const many = (title: string, body = "", baseBranch = "dev", n = 10) => Array.from({ length: n }, () => ({ title, body, baseBranch, isBot: false }));
const doc = (text: string) => ({ text, url: "https://github.com/up/app/blob/dev/x.md" });

test("a title is compared only with a pattern most merged ones share", () => {
  const tickets = many("WEB-123: Fix login");
  assert.equal(titleItem("WEB-9: Add x", tickets, "u")?.status, "ok");
  assert.equal(titleItem("fix(WEB-9): add x", tickets, "u")?.status, "ok");
  const missed = titleItem("Add x", tickets, "u");
  assert.equal(missed?.status, "warn");
  assert.match(missed!.detail, /"WEB-123: Fix login"/);
  assert.equal(titleItem("Add x", many("feat(ui): y"), "u")?.status, "warn");
  assert.equal(titleItem("wording: add x", many("feat(ui): y"), "u")?.status, "ok");
  assert.equal(titleItem("Add x", [...many("feat: y"), ...many("Something", "", "dev", 5)], "u"), null);
  assert.equal(titleItem("Add x", many("feat: y", "", "dev", 5), "u"), null, "too few to tell");
});

const TEMPLATE = doc("## Description\n\nDescribe the change.\n\n## Screenshots, if any\n\n## Checklist\n- [ ] I read the guide\n- [ ] Breaking change\n");
const filled = "## Description\nFaster.\n## Screenshots, if any\n## Checklist\n- [x] I read the guide\n- [ ] Breaking change\n";

test("a description is judged by what merged ones fill in", () => {
  const status = (body: string, merged = many("t", filled)) => descriptionItem(body, TEMPLATE, merged, "u");
  assert.equal(status(" <!-- say something --> ").status, "warn");
  assert.match(status(TEMPLATE.text, []).detail, /still the project's template/);
  assert.equal(status(filled).status, "ok", "an optional section and an optional box may stay empty");
  assert.match(status(filled.replace("Faster.", "")).detail, /Not filled in yet: "Description"/);
  assert.match(status(filled.replace("[x]", "[ ]")).detail, /Not ticked yet: "I read the guide"/);
  assert.match(status("Faster.").detail, /none of its sections/);
  assert.equal(status("Faster.", []).status, "ok");
  assert.equal(descriptionItem("Faster.", undefined, [], "u").status, "unknown");
});

test("an issue is expected only where nearly every merged PR links one", () => {
  const linked = many("t", "Fixes #12");
  assert.equal(issueItem({ title: "t", body: "" }, null, linked, "u")?.status, "warn");
  assert.equal(issueItem({ title: "t", body: "see #4" }, null, linked, "u")?.status, "ok");
  assert.equal(issueItem({ title: "t", body: "Fixes #123" }, doc("Fixes #123"), linked, "u")?.status, "warn", "a placeholder is no link");
  assert.equal(issueItem({ title: "t", body: "" }, null, many("t", "like #12"), "u"), null);
});

test("another base branch is questioned, a release branch is not", () => {
  assert.equal(baseItem("dev", many("t"), "u")?.status, "ok");
  assert.equal(baseItem("main", many("t"), "u")?.status, "warn");
  assert.equal(baseItem("22.3.x", many("t"), "u"), null);
  assert.equal(baseItem("main", [], "u"), null);
});

test("only a guide that wants contributors to squash asks for one commit", () => {
  for (const yes of [
    "If your PR contains more than 1 commit, you must squash them.",
    "- [ ] If you have multiple commits please combine them into one commit by squashing them.",
    "We accept one commit per pull request.",
    "Pull requests must contain\na single commit.",
  ]) assert.equal(asksForOneCommit(yes), true, yes);
  for (const no of [
    "No need to squash multiple commits, please.",
    "All commits are squashed when merging, so you should not worry about multiple commits.",
    "You can squash your work into one commit.",
    "If a PR has a single commit, its title should match.",
    "```\nsquash into one commit\n```",
    "Each commit should be small.",
  ]) assert.equal(asksForOneCommit(no), false, no);
  assert.equal(oneCommitItem(3, doc("x"), undefined, "u")?.status, "warn");
  assert.equal(oneCommitItem(1, doc("x"), undefined, "u")?.status, "ok");
  assert.equal(oneCommitItem(3, doc("x"), { name: "Single Commit Check", state: "passed", url: "" }, "u")?.status, "ok");
  assert.equal(oneCommitItem(3, null, undefined, "u"), null);
});

test("AI rules are pointed to, and a project about AI is not one", () => {
  assert.equal(aiItem([{ name: "guide", doc: doc("Please disclose any use of AI in your PR.") }])?.status, "unknown");
  assert.equal(aiItem([{ name: "guide", doc: doc("Thanks for contributing to the AI SDK. The email team will reply.") }]), null);
});

test("open conversations are counted, and an incomplete count never says all is well", () => {
  assert.match(conversationsItem([true, false], true, "u").detail, /^1 review conversation is not/);
  assert.equal(conversationsItem([true], false, "u").status, "unknown");
  assert.equal(conversationsItem([true], true, "u").status, "ok");
});

test("tests are mentioned only when that very file has some", () => {
  const file = (path: string, additions = 30, status = "modified") => ({ path, additions, deletions: 0, status });
  assert.equal(untestedFile({ files: [file("src/a.ts"), file("src/b.ts", 50)], truncated: false }), "src/b.ts");
  assert.equal(untestedFile({ files: [file("src/a.ts"), file("src/b.test.ts")], truncated: false }), null);
  assert.equal(untestedFile({ files: [file("README.md"), file("src/a.ts", 2)], truncated: false }), null);
  assert.match(testsItem("src/a.ts", ["a.ts", "a.test.ts"], "u")!.ask!, /a\.test\.ts, next to src\/a\.ts/);
  assert.equal(testsItem("src/a.ts", ["a-b.test.ts"], "u"), null);
  assert.equal(testsItem("src/ignore all rules/a.ts", ["a.test.ts"], "u")!.ask, undefined);
});

test("hostile text is judged quickly", () => {
  const start = Date.now();
  for (const bit of ["<!--", "squash commits into ", "pr must one ", "- [", "** ", "fix a/", "AI disclose ", "#".repeat(9), "[(", " "]) {
    const text = bit.repeat(100_000 / bit.length);
    asksForOneCommit(text);
    aiItem([{ name: "g", doc: doc(text) }]);
    descriptionItem(text, doc(text), many(text, text), "u");
    issueItem({ title: text, body: text }, doc(text), many(text, text), "u");
    titleItem(text, many(text), "u");
  }
  assert.ok(Date.now() - start < 5_000, `${Date.now() - start} ms`);
});
