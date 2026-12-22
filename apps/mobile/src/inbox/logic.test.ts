import assert from "node:assert/strict";
import { test } from "node:test";
import { askAbout, askAboutChecks, knownBadges, mergePage, plainText, sortChecks, sortInbox, timeAgo } from "./logic.ts";
import type { Badge, PrSummary } from "./types.ts";

const pr = (id: string, badges: Badge[], updatedAt = "2026-12-20T00:00:00Z"): PrSummary => ({
  id, badges, updatedAt, owner: "o", repo: "r", number: 1, title: id, url: "https://github.com/o/r/pull/1",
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
});

test("lists failed checks first", () => {
  const check = (name: string, state: "passed" | "failed" | "running") => ({ name, state, url: "" });
  const checks = [check("a", "passed"), check("b", "running"), check("c", "failed")];
  assert.deepEqual(sortChecks(checks).map((c) => c.name), ["c", "b", "a"]);
});

test("prepares instructions from comments and checks", () => {
  const thread = { id: "1", author: "boss", isBot: false, body: "**Rename** this", path: "a.ts", line: 4, url: "", at: "" };
  assert.equal(askAbout(thread), "Address this review comment from boss on a.ts line 4:\n\nRename this");
  assert.match(askAboutChecks([{ name: "lint", state: "failed", url: "" }, { name: "ok", state: "passed", url: "" }]), /: lint\. /);
});
