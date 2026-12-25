import assert from "node:assert/strict";
import { test } from "node:test";
import { attachChecks, attachComment, buildInstruction, canUpdateBranch, countForYou, filterPrs, groupInbox, historyWarning, isConflict, isStale, knownBadges, mergeNote, mergePage, ofRole, onlyAnswered, runLabel, slowNote, wantsAnswer, parsePatch, plainText, presentBadges, prState, sortChecks, sortInbox, timeAgo } from "./logic.ts";
import type { Badge, PrSummary } from "./types.ts";

const pr = (id: string, badges: Badge[], updatedAt = "2026-12-20T00:00:00Z"): PrSummary => ({
  id, badges, updatedAt, owner: "o", repo: "r", number: 1, title: id, url: "https://github.com/o/r/pull/1",
});
test("explains why a big merge shows only a few files", () => {
  assert.equal(mergeNote({ from: "dev", otherFiles: 251 }, 4), "Claude merged dev. Check the files below. The other 251 files only take in the project's latest code, exactly as it is there.");
  assert.equal(mergeNote({ from: "dev", otherFiles: 1 }, 0), "Claude merged dev, and nothing needed a decision. The other file only takes in the project's latest code, exactly as it is there.");
  assert.equal(mergeNote({ from: "dev", otherFiles: 0 }, 1), "Claude merged dev. Check the file below.");
});

const ids = (items: PrSummary[]) => items.map((i) => i.id);

test("sorts by the most urgent badge, then newest first", () => {
  const items = [
    pr("none", []),
    pr("stale", ["stale"]),
    pr("old-reply", ["needs_reply"], "2026-12-01T00:00:00Z"),
    pr("ci", ["ci_failing"]),
    pr("new-reply", ["approved", "needs_reply"]),
  ];
  assert.deepEqual(ids(sortInbox(items)), ["new-reply", "old-reply", "ci", "stale", "none"]);
  assert.equal(items[0].id, "none");
});

test("ignores badges it does not know", () => {
  const future = "brand_new" as Badge;
  assert.deepEqual(knownBadges([future, "approved"]), ["approved"]);
  assert.deepEqual(ids(sortInbox([pr("new", [future]), pr("stale", ["stale"])])), ["stale", "new"]);
});

test("a pull request shows what blocks it before its approval", () => {
  assert.equal(prState(["ci_failing", "conflict", "approved"]), "conflict");
  assert.equal(prState(["approved", "ci_failing"]), "ci_failing");
  assert.equal(prState(["approved", "stale"]), "approved");
  assert.equal(prState(["needs_reply", "ci_waiting"]), "open");
});

test("merges pages without duplicates", () => {
  const merged = mergePage([pr("a", []), pr("b", [])], [pr("b", ["stale"]), pr("c", [])]);
  assert.deepEqual(ids(merged), ["a", "b", "c"]);
  assert.deepEqual(merged[1].badges, ["stale"]);
});

test("describes how long ago", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(timeAgo("2026-12-22T11:59:40Z", now), "just now");
  assert.equal(timeAgo("2026-12-22T11:15:00Z", now), "45 min ago");
  assert.equal(timeAgo("2026-12-22T09:00:00Z", now), "3 h ago");
  assert.equal(timeAgo("2026-12-19T12:00:00Z", now), "3 d ago");
  assert.deepEqual(["2026-11-02T12:00:00Z", "2026-09-22T12:00:00Z", "2026-01-02T12:00:00Z", "2022-06-05T12:00:00Z"].map((t) => timeAgo(t, now)), ["50 d ago", "3 mo ago", "11 mo ago", "4 y ago"]);
  assert.equal(timeAgo("nonsense", now), "");
});

test("shows comments as readable text", () => {
  const body = [
    "<!-- hidden -->",
    "## Summary",
    "**Fix** the [guard](https://x.test) here.",
    "<details><summary>a</summary><details><summary>b</summary>inner</details>outer</details>",
    "![img](https://x.test/i.png)<sub>small</sub>",
  ].join("\r\n");
  assert.equal(plainText(body), "Summary\nFix the guard here.\n\nsmall");
  assert.equal(plainText("a < b && c > d"), "a < b && c > d");
  assert.equal(plainText("- use `x`\n\n```ts\nconst a = 1;\n```"), "• use x\n\nconst a = 1;");
});

test("code in a comment is shown as it was written", () => {
  assert.equal(plainText("Use `<Button>`, not `<div>`, and **not** `a**b**`."), "Use <Button>, not <div>, and not a**b**.");
  assert.equal(plainText("See:\n```c++\n# include <map>\n- x\n```\n<b>ok</b>"), "See:\n# include <map>\n- x\nok");
  assert.equal(plainText("<details>\n```\nlog\n```\n</details><!-- `id` -->Fix it"), "Fix it");
  assert.equal(plainText("```js\nnever closed <b>"), "never closed");
});

test("lists failed checks first", () => {
  const check = (name: string, state: "passed" | "failed" | "running") => ({ name, state, url: "" });
  const checks = [check("a", "passed"), check("b", "running"), check("c", "failed")];
  assert.deepEqual(sortChecks(checks).map((c) => c.name), ["c", "b", "a"]);
});

test("an instruction is the user's words, then what they attached", () => {
  const thread = { id: "1", author: "boss", isBot: false, body: "**Rename** this", path: "a.ts", line: 4, url: "", at: "" };
  const comment = attachComment(thread);
  assert.equal(comment.title, "boss · a.ts:4");
  assert.equal(buildInstruction(" do it ", [comment]), "do it\n\nReview comment from boss on a.ts line 4:\nRename this");
  const checks = attachChecks([{ name: "lint", state: "failed", url: "" }, { name: "ok", state: "passed", url: "" }]);
  assert.equal(buildInstruction("", [checks!]), "Fix the following on this branch.\n\nFailing checks: lint");
  assert.equal(attachChecks([]), null);
  assert.equal(buildInstruction("  ", []), "");
});

test("groups the inbox by who has to act", () => {
  const ready = { ...pr("ready", []), activeRun: { id: "r", state: "staged" as const, instruction: "", createdAt: "" } };
  const groups = groupInbox([pr("reply", ["needs_reply"]), pr("ok", ["approved"]), pr("old", ["stale"]), pr("both", ["conflict", "stale"]), ready], "author");
  assert.deepEqual(groups.map((g) => [g.title, ids(g.data)]), [["Needs you", ["reply", "both", "ready"]], ["Waiting on others", ["ok"]], ["Quiet", ["old"]]]);
  assert.deepEqual(groupInbox([], "author"), []);
});

test("groups reviews by whether the user or the author has to act", () => {
  const items = [pr("asked", ["review_requested", "stale"]), pr("pushed", ["new_commits"]), pr("red", ["ci_failing"]), pr("old", ["stale"])];
  const groups = groupInbox(items, "reviewer");
  assert.deepEqual(groups.map((g) => [g.title, ids(g.data)]), [["Waiting for you", ["asked", "pushed"]], ["Waiting on the author", ["red"]], ["Quiet", ["old"]]]);
  assert.equal(countForYou(items, "reviewer"), 2);
  assert.equal(countForYou(items, "author"), 1);
});

test("keeps the user's own pull requests out of the review list, even from an older backend", () => {
  const items = [pr("unmarked", []), { ...pr("own", []), role: "author" as const }, { ...pr("theirs", []), role: "reviewer" as const }];
  assert.deepEqual(ids(ofRole(items, "author")), ["unmarked", "own"]);
  assert.deepEqual(ids(ofRole(items, "reviewer")), ["theirs"]);
});

test("filters by title, repository, number and badge", () => {
  const items = [
    { ...pr("a", ["stale"]), title: "Fix the Login page", owner: "acme", repo: "web", number: 41 },
    { ...pr("b", ["conflict", "stale"]), title: "Add tests (.*)", owner: "acme", repo: "login-api", number: 7 },
  ];
  const found = (query: string, badge: Badge | null = null) => ids(filterPrs(items, query, badge));
  assert.deepEqual(found("  "), ["a", "b"]);
  assert.deepEqual(found("LOGIN"), ["a", "b"]);
  assert.deepEqual(found("login fix"), ["a"]);
  assert.deepEqual(found("acme/web"), ["a"]);
  assert.deepEqual(found("#7"), ["b"]);
  assert.deepEqual(found("(.*)"), ["b"]);
  assert.deepEqual(found("", "conflict"), ["b"]);
  assert.deepEqual(found("fix", "conflict"), []);
  assert.deepEqual(presentBadges(items), ["conflict", "stale"]);
});

test("a list is stale after five minutes", () => {
  const now = Date.parse("2026-12-22T12:00:00Z");
  assert.equal(isStale("2026-12-22T11:56:00Z", now), false);
  assert.equal(isStale("2026-12-22T11:54:00Z", now), true);
  assert.equal(isStale("2026-12-22T12:01:00Z", now), false);
});

test("tells a conflict from other failures, and warns about replaced history", () => {
  assert.equal(isConflict(new Error("The latest code conflicts with this PR. Ask Claude to resolve the merge conflict.")), true);
  assert.equal(isConflict(new Error("GitHub could not be read; try again")), false);
  assert.match(historyWarning("fix/x"), /replaces the history of fix\/x.*must reset/);
});

test("tells a question from a request", () => {
  for (const words of ["What this PR is about?", "what does this do", "Why is it slow", "Is it tested?", "And on Windows?", "Please explain this file", "can you explain the change?", "Do the checks pass?"]) assert.equal(wantsAnswer(words), true, words);
  for (const words of ["", "Fix the tests", "Can you rename this?", "Do what the reviewers asked", "Is broken, fix it", "When the user taps Save, show a message", "Explain the flag in the readme and add an example", "What you did is wrong, fix it"]) assert.equal(wantsAnswer(words), false, words);
});

test("a question that was sent as a change counts as answered", () => {
  const run = { state: "failed", mode: "change", instruction: "What this PR is about?", reason: "Claude said: It adds a page." } as const;
  assert.equal(runLabel(run), "Claude answered");
  assert.equal(onlyAnswered({ ...run, instruction: "Fix the page" }), false);
  assert.equal(runLabel({ ...run, reason: "GitHub never started the run." }), "No change made");
});

test("numbers the lines of a patch", () => {
  const lines = parsePatch("@@ -3,3 +5,3 @@ fn()\n a\n-b\n+c\n d\n\\ No newline at end of file");
  assert.deepEqual(lines.map((l) => [l.kind, l.text, l.number]), [
    ["hunk", "fn()", undefined], ["context", "a", 5], ["del", "b", 4], ["add", "c", 6], ["context", "d", 7], ["note", "No newline at end of file", undefined],
  ]);
});

test("offers a branch update only when a check fails, the branch is behind and nothing is in the way", () => {
  const detail = { badges: [], behindBy: 2, checks: [{ name: "e2e", state: "failed", url: "" }] } as unknown as Parameters<typeof canUpdateBranch>[0];
  const run = (state: "staged" | "failed") => ({ id: "r", state, instruction: "", createdAt: "" });
  assert.equal(canUpdateBranch(detail, null), true);
  assert.equal(canUpdateBranch(detail, run("failed")), true);
  assert.equal(canUpdateBranch(detail, run("staged")), false);
  assert.equal(canUpdateBranch({ ...detail, behindBy: 0 }, null), false);
  assert.equal(canUpdateBranch({ ...detail, checks: [] }, null), false);
  assert.equal(canUpdateBranch({ ...detail, badges: ["conflict"] }, null), false);
});

test("a step that takes long says so, and that the user can leave", () => {
  const gemini = { id: "gemini", name: "Gemini" } as const;
  assert.equal(slowNote(gemini, 119), null);
  assert.match(slowNote(gemini, 120) ?? "", /Google may be making Gemini wait.*Gemini carries on/);
  assert.equal(slowNote({ id: "claude", name: "Claude" }, 120), null);
  assert.doesNotMatch(slowNote({ id: "claude", name: "Claude" }, 300) ?? "Google", /Google/);
});
