import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_INSTRUCTION } from "./logic.ts";
import { approvalWarnings, attachCheckup, attachConversation, checkupSummary, confirmReview, groupComments, needsText, openConversations, overLimit, sortCheckup } from "./review.ts";
import type { CheckupItem, PrThread } from "./types.ts";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 20, 0, minute)).toISOString();
const general = (id: string, author: string, minute = 0): PrThread => ({ id, author, isBot: false, body: `text ${id}`, url: "https://github.com/o/r/pull/1", at: at(minute) });
const inline = (id: string, minute: number, more: Partial<PrThread> = {}): PrThread => ({ ...general(id, "reviewer", minute), path: "src/a.ts", line: 4, ...more });
const ids = (list: { id: string }[]) => list.map((c) => c.id);

test("groups inline comments by conversation, oldest comment first, latest activity first", () => {
  const groups = groupComments([inline("reply", 9, { conversation: "x", line: undefined }), general("g", "maintainer", 5), inline("first", 1, { conversation: "x" }), inline("other", 2, { conversation: "y" })]);
  assert.deepEqual(ids(groups), ["conversation:x", "g", "conversation:y"]);
  assert.deepEqual(ids(groups[0].comments), ["first", "reply"]);
  assert.equal(groups[0].line, 4);
});

test("keeps inline comments apart when the backend sent no conversation", () => {
  assert.equal(groupComments([inline("a", 1), inline("b", 2)]).length, 2);
});

test("open leaves out resolved conversations and the user's own general comments", () => {
  const all = groupComments([
    inline("done", 1, { conversation: "done", resolved: true }),
    inline("todo", 2, { conversation: "todo", resolved: false, outdated: true }),
    inline("unsaid", 3, { conversation: "unsaid" }),
    general("mine", "Me", 4),
    general("theirs", "maintainer", 5),
  ]);
  assert.deepEqual(ids(openConversations(all, "me")), ["theirs", "conversation:unsaid", "conversation:todo"]);
  assert.ok(ids(openConversations(all, null)).includes("mine"));
});

test("shows everything when GitHub said nothing about any conversation", () => {
  const all = groupComments([inline("a", 1, { conversation: "a" }), general("mine", "me", 2)]);
  assert.equal(openConversations(all, "me").length, 2);
});

test("gives Claude the whole conversation and says when a comment was shortened", () => {
  const [talk] = groupComments([inline("a", 1, { conversation: "x" }), inline("b", 2, { conversation: "x", author: "helper[bot]" })]);
  assert.deepEqual(attachConversation(talk), {
    id: "conversation:x",
    title: "reviewer · a.ts:4",
    text: "Review conversation on src/a.ts line 4:\nreviewer wrote:\ntext a\n\nhelper wrote:\ntext b",
  });
  const [long] = groupComments([{ ...general("g", "maintainer"), body: "x".repeat(4_010) }]);
  const attached = attachConversation(long);
  assert.match(attached!.text, /last 10 characters of this comment were left out/);
  assert.match(attached!.title, /shortened/);
  assert.equal(attachConversation(groupComments([{ ...general("h", "bot"), body: "<!-- hidden -->" }])[0]), null);
});

test("says by how much a selection is too long", () => {
  const a = { id: "a", title: "a", text: "x".repeat(MAX_INSTRUCTION - 10) };
  assert.equal(overLimit("Fix it", [a]), 0);
  assert.equal(overLimit("Fix it", [a, { ...a, id: "b", text: "12345" }]), 5);
});

test("a conversation says what the user may do in it", () => {
  const [talk, plain] = groupComments([
    inline("a", 1, { conversation: "x", thread: "T1", canReply: true, canResolve: false }), inline("b", 9, { conversation: "x" }), general("g", "maintainer"),
  ]);
  assert.deepEqual([talk.thread, talk.canReply, talk.canResolve], ["T1", true, false]);
  assert.deepEqual([plain.thread, plain.canReply, plain.canResolve], [undefined, false, false]);
});

test("comments on lines are enough for a comment, and the confirmation counts them", () => {
  assert.deepEqual([needsText("comment", 1), needsText("comment"), needsText("request_changes", 1), needsText("approve")], [false, true, true, false]);
  const pr = { owner: "octocat", repo: "notes-app", number: 7, title: "Fix it" };
  const files = { files: [], truncated: false };
  assert.match(confirmReview("comment", pr, files, 2).message, /its 2 comments on lines are posted publicly/);
  assert.match(confirmReview("comment", pr, files).message, /Your review is posted publicly/);
});

test("sums up the checkup without calling unchecked things ready", () => {
  const item = (status: CheckupItem["status"], ask?: string): CheckupItem => ({ id: status, status, title: status, detail: "", ask });
  assert.equal(checkupSummary([item("ok"), item("warn"), item("warn")]), "2 things to check");
  assert.equal(checkupSummary([item("ok"), item("unknown")]), "No problems found, 1 not checked");
  assert.equal(checkupSummary([item("ok")]), "Follows the project's rules");
  assert.deepEqual(ids(sortCheckup([item("ok"), item("unknown"), item("warn")])), ["warn", "unknown", "ok"]);
  assert.equal(attachCheckup(item("warn")), null);
  assert.equal(attachCheckup(item("warn", "Add a test"))?.text, "Add a test");
});

test("warns about workflow files and unseen files only when approving", () => {
  const file = (path: string) => ({ path, additions: 1, deletions: 0 });
  const files = { files: [file("src/a.ts"), file(".github/workflows/ci.yml")], truncated: true };
  const pr = { owner: "o", repo: "r", number: 7, title: "Add a thing" };
  assert.equal(approvalWarnings(files).length, 2);
  assert.deepEqual(approvalWarnings({ files: [file("docs/.github/workflows/x.md")], truncated: false }), []);
  const approve = confirmReview("approve", pr, files);
  assert.equal(approve.title, "Approve o/r #7?");
  assert.match(approve.message, /ci\.yml/);
  assert.match(approve.message, /publicly on GitHub as you/);
  assert.doesNotMatch(confirmReview("comment", pr, files).message, /ci\.yml/);
  assert.deepEqual([needsText("approve"), needsText("request_changes"), needsText("comment")], [false, true, true]);
});
