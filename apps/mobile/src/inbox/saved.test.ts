import assert from "node:assert/strict";
import { test } from "node:test";
import { CHUNK, MAX_CHUNKS, pack, piecesIn, type Saved, type SavedNews, split, unpack } from "./saved.ts";
import type { PrSummary } from "./types.ts";

const pr = (n: number, more: Partial<PrSummary> = {}): PrSummary => ({
  id: `id-${n}`, owner: "octocat", repo: "notes-app", number: n, title: `Fix ${n}`, url: `https://github.com/octocat/notes-app/pull/${n}`,
  badges: ["ci_failing"], role: "author", updatedAt: "2026-12-20T10:00:00.000Z", ...more,
});
const at = "2026-12-22T00:00:00.000Z";
const lists: Saved = {
  login: "octocat",
  author: { syncedAt: at, items: [pr(1, { draft: true }), pr(2, { title: "नमस्ते “quotes” 🎉" })] },
  reviewer: { syncedAt: at, items: [pr(3, { role: "reviewer", author: "hubot" })] },
  projects: { at: 5, items: [{ owner: "octocat", repo: "notes-app", openPulls: 2, openIssues: 0 }, { owner: "hubot", repo: "bot" }], issues: [{ id: "i", owner: "octocat", repo: "notes-app", number: 9, title: "Dark mode" }], suggestions: [{ owner: "hubot", repo: "tools" }] },
};
const news: SavedNews = {
  count: 4,
  items: [
    { id: "n1", kind: "ci_failing", text: "A check failed", prId: "id-1", about: { kind: "pr", owner: "octocat", repo: "notes-app", number: 1, title: "Fix 1" }, at, read: false, open: true },
    { id: "n2", kind: "answered", text: "Codex answered your question", prId: "i", runId: "r", agent: "codex", at, read: true },
  ],
};
const kept = (saved: Saved, user = "u1") => split(pack(user, saved), "a1");

test("what is kept comes back the same, for the same user only", () => {
  assert.deepEqual(unpack(kept(lists), "u1"), lists);
  assert.deepEqual(unpack(kept(lists), "u2"), {});
  assert.deepEqual(unpack(kept({}), "u1"), {});
});

test("the inbox is kept with its count, without rows that make no sense", () => {
  assert.deepEqual(unpack(kept({ ...lists, news }), "u1"), { ...lists, news });
  const text = JSON.stringify({ format: 1, user: "u1", news: { count: 1, items: [null, 3, { id: "x" }, news.items[0]] } });
  assert.deepEqual(unpack(split(text, "a"), "u1").news, { count: 1, items: [news.items[0]] });
});

test("a copy from before suggestions were kept still counts", () => {
  const projects = { at: 5, items: [], issues: [] };
  assert.deepEqual(unpack(kept({ projects }), "u1"), { projects });
  const text = JSON.stringify({ format: 1, user: "u1", projects: { at: 5, suggestions: [["hubot", "tools"], ["hubot"], 3] } });
  assert.deepEqual(unpack(split(text, "a"), "u1").projects?.suggestions, [{ owner: "hubot", repo: "tools" }]);
});

test("the user's own profile is kept while there is room, and never takes the place of a list", () => {
  const profile = { at: 7, value: { login: "octocat", isYou: true, pinnedByStars: false, pinned: [], recent: [], bio: "I ♥ notes" } };
  assert.deepEqual(unpack(kept({ ...lists, profile }), "u1"), { ...lists, profile });
  const long = { at: 7, value: { ...profile.value, bio: "x".repeat(CHUNK * MAX_CHUNKS) } };
  assert.deepEqual(unpack(kept({ ...lists, profile: long }), "u1"), lists);
  assert.deepEqual(unpack(split(JSON.stringify({ format: 1, user: "u1", profile: { at: 7, value: { login: 3 } } }), "a"), "u1"), {});
});

test("a run on a pull request is never kept: its instruction can quote comments", () => {
  const activeRun = { id: "r", state: "running" as const, instruction: "secret words", createdAt: at };
  const text = pack("u1", { author: { syncedAt: at, items: [pr(1, { activeRun })] } });
  assert.doesNotMatch(text, /secret/);
});

test("long lists are cut to fit, in pieces that every phone accepts", () => {
  const items = Array.from({ length: 60 }, (_, i) => pr(i, { title: "शीर्षक".repeat(40) }));
  const pieces = kept({ author: { syncedAt: at, items }, reviewer: { syncedAt: at, items } });
  assert.ok(pieces.length <= MAX_CHUNKS && pieces.every((p) => Buffer.byteLength(p) <= 2048), String(pieces.length));
  assert.equal(piecesIn(pieces[0]), pieces.length);
  const back = unpack(pieces, "u1").author!.items;
  assert.ok(back.length >= 5 && back.length < 60);
  assert.equal(back[0].title, items[0].title);
});

test("incomplete, mixed, damaged and unknown copies count as none", () => {
  const pieces = kept({ author: { syncedAt: at, items: Array.from({ length: 15 }, (_, i) => pr(i, { title: "x".repeat(200) })) } });
  assert.ok(pieces.length > 1);
  const other = split(pack("u1", lists).padEnd(CHUNK * pieces.length), "b2");
  for (const each of [[], [null], ["junk"], pieces.slice(1), pieces.slice(0, -1), [...pieces.slice(0, -1), null], [...pieces.slice(0, -1), other.at(-1)!], [pieces[0].slice(0, 50), ...pieces.slice(1)]]) {
    assert.deepEqual(unpack(each, "u1"), {});
  }
  const as = (value: unknown) => unpack(split(JSON.stringify(value), "c"), "u1");
  assert.deepEqual(as(null), {});
  assert.deepEqual(as({ format: 99, user: "u1", login: "octocat" }), {});
  assert.deepEqual(as({ format: 1, user: "u1", login: 7, author: { at: "never", rows: [] }, reviewer: 3, projects: { at: "x" } }), {});
  assert.equal(piecesIn("a/999999|"), MAX_CHUNKS);
});

test("a row that makes no sense is left out, and the others stay", () => {
  const good = ["id-1", "octocat", "notes-app", 1, "Fix 1", ["ci_failing"], "", at];
  const text = JSON.stringify({ format: 1, user: "u1", author: { at, rows: [null, 4, ["id"], [...good.slice(0, 3), "1", ...good.slice(4)], good] } });
  assert.deepEqual(unpack(split(text, "a"), "u1").author!.items.map((i) => i.id), ["id-1"]);
});
