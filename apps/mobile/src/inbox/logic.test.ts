import assert from "node:assert/strict";
import { test } from "node:test";
import { knownBadges, mergePage, sortInbox, timeAgo } from "./logic.ts";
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
