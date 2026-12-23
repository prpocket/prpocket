import assert from "node:assert/strict";
import { test } from "node:test";
import { marked, News, shownNews, withFirstPage } from "./news.ts";
import type { NewsItem, NewsMark, NewsPage } from "./types.ts";

/** The higher the number, the newer. */
const item = (n: number, more: Partial<NewsItem> = {}): NewsItem => ({ id: `n${n}`, kind: "ci_failing", text: "A check failed", prId: `p${n}`, at: new Date(Date.UTC(2026, 11, 1) + n * 60_000).toISOString(), read: false, ...more });
const ids = (items: NewsItem[] | null | undefined) => items?.map((i) => i.id);
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** A server whose answers come when the test says so. */
function server() {
  const lists: { answer: (page: NewsPage) => void; fail: (e: Error) => void; before?: string; unread?: boolean }[] = [];
  const marks: { mark: NewsMark; done: () => void; refuse: () => void }[] = [];
  const source = {
    listNews: (options: { before?: string; unread?: boolean }) => new Promise<NewsPage>((answer, fail) => void lists.push({ answer, fail, ...options })),
    markNews: (mark: NewsMark) => new Promise<void>((done, fail) => void marks.push({ mark, done, refuse: () => fail(new Error("no")) })),
  };
  return { source, lists, marks };
}
async function filled(items: NewsItem[], unread = items.filter((i) => !i.read).length, next?: string) {
  const world = server();
  const news = new News();
  const loading = news.load(world.source, "all");
  world.lists[0].answer({ items, unread, ...(next ? { next } : {}) });
  await loading;
  return { ...world, news, all: () => shownNews(news.state(), "all"), unread: () => shownNews(news.state(), "unread") };
}

test("a mark shows at once, and is taken back when the server refuses", async () => {
  const { news, source, marks, all } = await filled([item(2), item(1)], 5);
  const read = news.mark(source, { ids: ["n2"], as: "read" });
  const done = news.mark(source, { ids: ["n1"], as: "done" });
  assert.deepEqual([ids(all().items), all().items?.[0].read, news.state().count], [["n2"], true, 3]);
  await settle();
  assert.equal(marks.length, 1, "one after the other");
  marks[0].done();
  assert.equal(await read, null);
  await settle();
  marks[1].refuse();
  assert.match(String(await done), /no/);
  assert.deepEqual([ids(all().items), all().items?.map((i) => i.read), news.state().count], [["n2", "n1"], [true, false], 4]);
});

test("an answer from before a mark arrived doesn't undo it", async () => {
  const { news, source, lists, marks, all } = await filled([item(1)]);
  const loading = news.load(source, "all");
  const mark = news.mark(source, { ids: ["n1"], as: "done" });
  await settle();
  marks[0].done();
  await mark;
  lists[1].answer({ items: [item(1)], unread: 1 });
  await settle();
  assert.deepEqual(ids(all().items), []);
  lists[2].answer({ items: [], unread: 0 });
  await loading;
  assert.deepEqual([ids(all().items), news.state().count, news.state().loading], [[], 0, false]);
});

test("who loads at the same time asks once, unless there may be more by now", async () => {
  const { news, source, lists } = await filled([item(1)]);
  const both = [news.load(source, "all"), news.load(source, "all")];
  assert.equal(lists.length, 2);
  news.expectMore();
  const third = news.load(source, "all");
  assert.equal(lists.length, 3);
  lists[1].answer({ items: [], unread: 0 });
  lists[2].answer({ items: [item(2), item(1)], unread: 2 });
  await Promise.all([...both, third]);
  assert.deepEqual(ids(news.state().all?.items), ["n2", "n1"]);
});

test("a failure keeps what is there and says why, until it works again", async () => {
  const { news, source, lists } = await filled([item(1)]);
  const loading = news.load(source, "all");
  lists[1].fail(new Error("Could not reach PRPocket."));
  await loading;
  assert.deepEqual([news.state().problem, ids(news.state().all?.items), news.state().loading], ["Could not reach PRPocket.", ["n1"], false]);
  const again = news.load(source, "all");
  lists[2].answer({ items: [], unread: 0 });
  await again;
  assert.equal(news.state().problem, null);
});

test("older pages stay under a new first page, unless something in between could be missing", async () => {
  const { news, source, lists, all } = await filled([item(4), item(3)], 4, "after-3");
  const more = news.loadMore(source, "all");
  assert.equal(lists[1].before, "after-3");
  lists[1].answer({ items: [item(2), item(1)], unread: 4, next: "after-1" });
  await more;
  assert.deepEqual([ids(all().items), all().more], [["n4", "n3", "n2", "n1"], true]);
  const old = news.state().all;
  assert.deepEqual(withFirstPage(old, { items: [item(5), item(4)], unread: 5, next: "after-4" }), { items: [5, 4, 3, 2, 1].map((n) => item(n)), next: "after-1" });
  assert.deepEqual(ids(withFirstPage(old, { items: [item(9), item(8)], unread: 9, next: "after-8" }).items), ["n9", "n8"]);
  assert.deepEqual(ids(withFirstPage(old, { items: [item(4)], unread: 1 }).items), ["n4"], "the whole list");
});

test("reading everything leaves what arrived since", () => {
  const lists = { all: { items: [item(3), item(2), item(1)], next: "x" }, count: 40 };
  const after = marked(lists, { until: item(2).at, as: "read" });
  assert.deepEqual([after.all?.items.map((i) => i.read), after.count], [[false, true, true], 1]);
  assert.deepEqual(marked(after, { until: item(2).at, as: "read" }), after, "twice is the same");
});

test("a page's news is read with it: a pull request's without its runs, and a run's alone", () => {
  const items = [item(3, { prId: "p" }), item(2, { prId: "p", runId: "r" }), item(1)];
  const readBy = (mark: NewsMark) => marked({ all: { items }, count: 3 }, mark).all?.items.filter((i) => i.read).map((i) => i.id);
  assert.deepEqual([readBy({ prId: "p", as: "read" }), readBy({ runId: "r", as: "read" })], [["n3"], ["n2"]]);
  assert.equal(marked({ all: { items: [item(1, { read: true })] }, count: 0 }, { ids: ["n1"], as: "unread" }).count, 1);
});

test("the unread ones show at once from the whole list, but never as none before the server said so", async () => {
  const some = await filled([item(2), item(1, { read: true })], 1);
  assert.deepEqual(ids(some.unread().items), ["n2"]);
  const hidden = await filled([item(2, { read: true })], 3, "x");
  assert.equal(hidden.unread().items, null);
  const loading = hidden.news.load(hidden.source, "unread");
  assert.equal(hidden.lists[1].unread, true);
  hidden.lists[1].answer({ items: [item(1)], unread: 1 });
  await loading;
  assert.deepEqual(ids(hidden.unread().items), ["n1"]);
  void hidden.news.mark(hidden.source, { ids: ["n1"], as: "read" });
  assert.deepEqual([ids(hidden.unread().items), hidden.news.state().count], [[], 0]);
});

test("starts with what the phone kept", () => {
  const news = new News({ items: [item(1)], count: 7 });
  assert.deepEqual([ids(news.state().all?.items), news.state().count, news.toKeep()], [["n1"], 7, { items: [item(1)], count: 7 }]);
  assert.equal(new News().toKeep(), undefined);
});
