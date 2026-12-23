import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "./errors.ts";
import { getPr, type InboxDeps, type PrRow, refresh } from "./inbox.ts";
import { type As, type NewsEntry, type NewsRow, type NewsStore, notePr, prNews, type Which } from "./news.ts";
import { listNews, markNews, NEWS_PAGE } from "./news-list.ts";
import { getRun, type RunDeps, type RunRow } from "./runs.ts";

const user = { id: "u", login: "octocat" };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const refused = (code: string) => (e: unknown) => e instanceof ApiError && e.code === code;
const WORDS = "secret words of a maintainer";

function newsStore() {
  const kept = new Map<string, NewsEntry>();
  let down = false;
  const store: NewsStore = {
    add: async (userId, entries) => {
      if (down) throw new Error("no database");
      for (const e of entries) if (!kept.has(`${userId} ${e.key}`)) kept.set(`${userId} ${e.key}`, e);
    },
    page: async () => ({ rows: [], unread: 0 }),
    mark: async () => {},
  };
  return { store, all: () => [...kept.values()], kinds: () => [...kept.values()].map((e) => e.kind), fail: (on = true) => void (down = on) };
}

/** One or more of the user's pull requests, which the app and the timer both read. */
function world() {
  const news = newsStore();
  const state = {
    now: Date.parse("2026-12-23T12:00:00Z"),
    updatedAt: "2026-12-20T00:00:00Z",
    comment: null as string | null,
    checks: "passed",
    reviewsAt: null as string | null,
    toReview: [] as object[],
    saveFails: false,
  };
  const iso = () => new Date(state.now).toISOString();
  const pull = (number: number) => ({ owner: "octocat", repo: "notes-app", number, title: "Dark mode", url: "u", updatedAt: state.updatedAt });
  let rows: PrRow[] = [];
  const github = {
    searchOpenPulls: async () => ({ pulls: [pull(1)], complete: true }),
    searchReviewPulls: async () => ({ pulls: state.toReview, complete: true }),
    glance: async () => [],
    getPull: async () => ({ open: true, headSha: "a", mergeable: true, title: "Dark mode", url: "u", updatedAt: state.updatedAt, head: null, requestedReviewers: ["octocat"] }),
    listChecks: async () => [{ name: "ci", state: state.checks, url: "u" }],
    listIssueComments: async () => (state.comment ? [{ id: "1", author: "hubot-fan", isBot: false, body: WORDS, url: "u", at: state.comment }] : []),
    listReviewComments: async () => [], listReviews: async () => [], listCommits: async () => [], listConversations: async () => ({ conversations: [] }),
    lookIntoFailures: async () => null, findFork: async () => null,
  };
  const change = (id: string, patch: object) => void (rows = rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const inbox = {
    now: () => state.now, github: async () => github, news: news.store,
    store: {
      claimSync: async () => ({ ok: true }), finishSync: async (_u: string, at: string) => void (state.reviewsAt = at), getSyncedAt: async () => state.reviewsAt,
      listRows: async () => rows.map((r) => ({ ...r })), getRow: async (_u: string, id: string) => rows.find((r) => r.id === id) ?? null,
      savePulls: async (_u: string, role: PrRow["role"], pulls: ReturnType<typeof pull>[]) => {
        for (const p of pulls) {
          const old = rows.find((r) => r.number === p.number);
          if (old) change(old.id, { updatedAt: p.updatedAt, role, visitedAt: null });
          else rows.push({ ...p, id: uuid(p.number), role, author: null, facts: null, factsUpdatedAt: null, checkedAt: null, visitedAt: null, muted: false, unmutedAt: null });
        }
      },
      saveFacts: async (_u: string, id: string, u: object) => {
        if (state.saveFails) throw new Error("no database");
        change(id, Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined)));
      },
      touch: async () => {}, deleteRows: async () => {},
    },
  } as unknown as InboxDeps;
  const comment = () => void (state.comment = state.updatedAt = iso());
  const later = (minutes: number) => void (state.now += minutes * 60_000);
  return { state, news, inbox, github, comment, later, iso, change, pull, look: () => refresh(inbox, user), open: () => getPr(inbox, user, uuid(1)) };
}

test("the first look at someone's pull requests is not news, and the same news is written once", async () => {
  const { state, news, look, open, comment, later } = world();
  state.checks = "failed";
  await look();
  assert.deepEqual(news.all(), []);
  later(10);
  comment();
  later(5);
  await look();
  await look();
  await open();
  assert.deepEqual(news.all().map(({ key: _, ...e }) => e), [{
    kind: "needs_reply", prId: uuid(1), runId: null, agent: null, at: state.comment,
    about: { kind: "pr", owner: "octocat", repo: "notes-app", number: 1, title: "Dark mode" },
  }], "with the time of the comment");
  assert.doesNotMatch(JSON.stringify(news.all()), new RegExp(WORDS));
});

test("news is found by opening a pull request too, and twice at the same time it is one", async () => {
  const { news, look, open, comment, later } = world();
  await look();
  later(1);
  comment();
  await Promise.all([open(), look(), open()]);
  assert.deepEqual(news.kinds(), ["needs_reply"]);
});

test("news that was written before the pull request could be saved is not written again", async () => {
  const { state, news, look, later } = world();
  await look();
  later(40);
  state.checks = "failed";
  state.saveFails = true;
  await assert.rejects(look());
  state.saveFails = false;
  await look();
  assert.deepEqual(news.kinds(), ["ci_failing"]);
  assert.equal(news.all()[0].at, new Date(state.now).toISOString(), "nothing says when a check failed");
  // The same thing on another day is another event.
  state.checks = "passed";
  later(1);
  await look();
  state.checks = "failed";
  later(40);
  await look();
  assert.deepEqual(news.kinds(), ["ci_failing", "ci_failing"]);
});

test("a new request for a review is news, but not on the first look at that list or for a visited pull request", async () => {
  const { state, news, inbox, look, later, change, pull } = world();
  state.toReview = [{ ...pull(2), reviewRequested: true }];
  await look();
  assert.deepEqual(news.all(), []);
  later(10);
  state.toReview.push({ ...pull(3), reviewRequested: true });
  await look();
  assert.deepEqual(news.all().map((e) => [e.kind, e.prId]), [["review_requested", uuid(3)]]);

  const visited = world();
  await visited.look();
  visited.change(uuid(1), { visitedAt: visited.iso() });
  visited.comment();
  await getPr(visited.inbox, user, uuid(1));
  assert.deepEqual(visited.news.all(), []);
  assert.ok(inbox.news);
});

test("a muted pull request has no news, and what it missed isn't told later", async () => {
  const { news, look, later, comment, change, iso, state } = world();
  await look();
  change(uuid(1), { muted: true });
  comment();
  later(10);
  await look();
  state.checks = "failed";
  later(1);
  change(uuid(1), { muted: false, unmutedAt: iso() });
  later(40);
  await look();
  assert.deepEqual(news.all(), []);
});

test("several things at once are each their own news", () => {
  const facts = { headSha: "a", needsReply: false, approved: false, conflict: false, mergeablePending: false, checks: ["passed" as const] };
  const row = { id: uuid(1), owner: "o", repo: "r", number: 1, title: "t", url: "u", role: "author" as const, author: null, updatedAt: "2026-12-23T11:00:00Z", facts, factsUpdatedAt: null, checkedAt: "2026-12-23T11:30:00Z", visitedAt: null, muted: false, unmutedAt: null };
  const now = Date.parse("2026-12-23T12:00:00Z");
  const found = prNews(row, { ...row, facts: { ...facts, needsReply: true, conflict: true, botReview: true } }, null, now);
  assert.deepEqual(found.map((e) => e.kind), ["needs_reply", "conflict"], "and a bot's review isn't one");
  assert.ok(found.every((e) => e.at === new Date(now).toISOString()), "a pull request that wasn't touched since says nothing about when");
});

test("the inbox can't stop a pull request from being read", async () => {
  const { news, look, open, comment, later, inbox } = world();
  await look();
  news.fail();
  comment();
  later(5);
  await look();
  assert.deepEqual((await open()).badges, ["needs_reply"]);
  await notePr(undefined, "u", undefined, (await inbox.store.listRows("u"))[0], null, 0);
});

function runWorld(start: Partial<RunRow>) {
  const news = newsStore();
  let run = { id: uuid(9), prId: uuid(1), requestKey: "k", instruction: WORDS, handle: null, state: "queued", mode: "change", follows: null, agent: null, about: { kind: "issue", owner: "o", repo: "r", number: 4, title: "Totals" }, createdAt: "2026-12-01T00:00:00Z", ...start } as RunRow;
  const deps = {
    now: () => Date.parse("2026-12-23T12:00:00Z"), news: news.store,
    store: {
      get: async () => run, asideFor: async () => null, latestFor: async () => null,
      update: async (_u: string, _id: string, patch: Partial<RunRow>) => void (run = run.state === "discarded" ? run : { ...run, ...patch }),
    },
  } as unknown as RunDeps;
  return { news, deps, look: () => getRun(deps, "u", uuid(9)), end: (state: RunRow["state"]) => void (run = { ...run, state }) };
}

test("a run that ended is news once, whoever asks first, without any of its words", async () => {
  const { news, look } = runWorld({ agent: "codex" });
  await Promise.all([look(), look()]);
  await look();
  assert.deepEqual(news.all(), [{
    key: `run:${uuid(9)}`, kind: "no_change", prId: uuid(1), runId: uuid(9), agent: "codex", at: "2026-12-23T12:00:00.000Z",
    about: { kind: "issue", owner: "o", repo: "r", number: 4, title: "Totals" },
  }]);
  const question = runWorld({ mode: "ask" });
  await question.look();
  assert.deepEqual(question.news.kinds(), ["no_answer"]);
});

test("a run the user gave up on, or that goes on, is not news", async () => {
  const { news, deps, look, end } = runWorld({});
  const reading = deps.store.get;
  // Discarded on another phone while this one was asking.
  let first = true;
  deps.store.get = async (...args) => {
    const seen = await reading(...args);
    if (first) end("discarded");
    first = false;
    return seen;
  };
  await look();
  const young = runWorld({ createdAt: "2026-12-23T11:59:00Z" });
  await young.look();
  assert.deepEqual([news.all(), young.news.all()], [[], []]);
});

function listWorld(count: number) {
  const rows: NewsRow[] = Array.from({ length: count }, (_, i) => ({
    id: uuid(i + 1), kind: "answered", prId: uuid(1), runId: uuid(9), agent: "gemini", about: null, at: `2026-12-23T10:00:00.${String(999 - i)}+00:00`, read: i % 2 === 0, open: true,
  }));
  const marks: [string, Which, As, string][] = [];
  const asked: unknown[] = [];
  const store: NewsStore = {
    add: async () => {},
    page: async (userId, before, onlyUnread, limit) => {
      asked.push([userId, onlyUnread]);
      const from = before ? rows.findIndex((r) => r.id === before.id && r.at === before.at) + 1 : 0;
      return { rows: rows.slice(from, from + limit), unread: 7 };
    },
    mark: async (...args) => void marks.push(args),
  };
  return { store, marks, asked };
}

test("the list comes in pages, with a line of text for each", async () => {
  const { store, asked } = listWorld(NEWS_PAGE + 2);
  const first = await listNews(store, "u", null, null);
  assert.equal(first.items.length, NEWS_PAGE);
  assert.equal(first.unread, 7);
  assert.deepEqual(first.items[0], { id: uuid(1), kind: "answered", text: "Gemini answered your question", prId: uuid(1), runId: uuid(9), agent: "gemini", at: "2026-12-23T10:00:00.999Z", read: true, open: true });
  const second = await listNews(store, "u", first.next!, "unread");
  assert.deepEqual([second.items.map((i) => i.id), second.next], [[uuid(31), uuid(32)], undefined]);
  assert.deepEqual(asked, [["u", false], ["u", true]]);
  await assert.rejects(listNews(store, "u", "x", null), refused("invalid_request"));
  await assert.rejects(listNews(store, "u", null, "muted"), refused("invalid_request"));
});

test("news is marked by exactly one thing, and nothing unchecked reaches the database", async () => {
  const { store, marks } = listWorld(0);
  const mark = (body: unknown) => markNews(store, "u", body, 0);
  await mark({ ids: [uuid(1)], as: "done" });
  await mark({ prId: uuid(2), as: "read" });
  await mark({ runId: uuid(3), as: "read" });
  await mark({ until: "2026-12-23T10:00:00Z", as: "read" });
  await mark({ teamId: uuid(4), as: "read" });
  assert.deepEqual(marks.pop()?.[1], { teamId: uuid(4) });
  assert.deepEqual(marks.map(([u, which, as]) => [u, which, as]), [
    ["u", { ids: [uuid(1)] }, "done"], ["u", { prId: uuid(2) }, "read"], ["u", { runId: uuid(3) }, "read"], ["u", { until: "2026-12-23T10:00:00.000Z" }, "read"],
  ]);
  for (const bad of [
    null, {}, { as: "read" }, { ids: [], as: "read" }, { ids: ["x"], as: "read" }, { ids: Array(101).fill(uuid(1)), as: "read" }, { ids: uuid(1), as: "read" },
    { prId: "id.gt.0", as: "read" }, { until: "soon", as: "read" }, { until: 5, as: "read" }, { prId: uuid(1), runId: uuid(2), as: "read" }, { prId: uuid(1), as: "gone" },
  ]) await assert.rejects(mark(bad), refused("invalid_request"), JSON.stringify(bad));
  assert.equal(marks.length, 4);
});
