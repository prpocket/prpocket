import { test } from "node:test";
import assert from "node:assert/strict";
import { type Assigned, type AssignedItem, byAge, factsOf, findPeople, isRecent, nameless, pageOf, pointTo, progressOf } from "./assigned.ts";
import { httpPrSource } from "./http.ts";
import { parsePending } from "./known.ts";
import { openPointed } from "./pointed.ts";
import type { PrSource } from "./types.ts";

const NOW = Date.parse("2026-12-23T10:00:00Z");
const item = (more: Partial<AssignedItem> = {}): AssignedItem => ({
  owner: "up", repo: "notes-app", number: 12, title: "Dark mode", url: "https://github.com/up/notes-app/issues/12", createdAt: "2026-12-20T10:00:00Z", updatedAt: "2026-12-21T10:00:00Z", labels: [], ...more,
});
const ticket = item({ ticket: "WEB-4", number: 4, state: "doing", url: "https://notes.atlassian.net/browse/WEB-4" });
const own = { number: 20, url: "u", author: "octocat", mine: true };
const other = { number: 21, url: "u", author: "hubot", mine: false };

test("a row says where it is from, how old it is and how far", () => {
  assert.equal(factsOf(item(), NOW), "notes-app #12 · 3 d ago");
  assert.equal(factsOf(ticket, NOW), "notes-app WEB-4 · In progress · 3 d ago");
  assert.deepEqual([item(), item({ startedId: "i" }), item({ startedId: "i", pull: own }), item({ startedId: "i", pull: other })].map((i) => progressOf(i).map((p) => p.text)), [
    [], ["You started on it"], ["Your pull request #20"], ["You started on it", "hubot has a pull request, #21"],
  ]);
});

test("what nobody touched for a year stands apart, however old the rest is", () => {
  const old = item({ number: 1, createdAt: "2022-01-01T00:00:00Z", updatedAt: "2022-02-01T00:00:00Z" });
  const alive = item({ number: 2, createdAt: "2022-01-01T00:00:00Z" });
  assert.deepEqual(byAge([old, alive, item()], NOW), { recent: [alive, item()], older: [old] });
  assert.equal(byAge([item({ updatedAt: "" })], NOW).recent.length, 1);
});

test("it leads to the user's own pull request first, then to what they started", () => {
  assert.deepEqual(pageOf(item({ startedId: "i", pull: { ...own, id: "p" } })), { kind: "pull", id: "p" });
  assert.deepEqual(pageOf(item({ startedId: "i", pull: own })), { kind: "issue", id: "i" });
  assert.deepEqual(pageOf(item({ pull: { ...other, id: "p" } }))?.kind, "issue");
  assert.deepEqual(parsePending(pageOf(item())!.id), { owner: "up", repo: "notes-app", number: 12 });
  assert.equal(pageOf(ticket), null);
  assert.deepEqual(pageOf({ ...ticket, startedId: "i" }), { kind: "issue", id: "i" });
});

test("the AI's box can be about it, without asking which project a ticket belongs to", async () => {
  const calls: string[] = [];
  const source = new Proxy({}, {
    get: (_, name) => async (project: { repo: string } | undefined, which: unknown) => {
      calls.push([name, project?.repo, which].filter(Boolean).join(" "));
      return name === "listProjects" ? { items: [{ owner: "up", repo: "notes-app" }] } : { id: "x" };
    },
  }) as PrSource;
  const open = (one: AssignedItem) => {
    const { pointed, into } = pointTo(one);
    return openPointed(source, pointed, into);
  };
  assert.deepEqual([await open(item()), await open(ticket), await open(item({ pull: own })), await open(item({ pull: other }))], [
    { id: "x", onIssue: true }, { id: "x", onIssue: true }, { id: "x", onIssue: false }, { id: "x", onIssue: true },
  ]);
  assert.deepEqual(calls.filter((c) => c !== "listProjects"), ["openIssue notes-app 12", "openTicket notes-app WEB-4", "openPull notes-app 20", "openIssue notes-app 12"]);
});

test("only a Jira nobody was asked about needs a name", () => {
  const project = { owner: "up", repo: "notes-app" };
  const found: Assigned = { items: [], more: false, problems: [], jiras: [{ host: "a", project }, { host: "b", project, name: null }, { host: "c", project, name: "Mona Lisa" }] };
  assert.deepEqual(nameless(found).map((j) => j.host), ["a"]);
  const people = [{ id: "1", name: "Mona Lisa" }, { id: "2", name: "Lisa Hub" }];
  assert.deepEqual([findPeople(people, " lisa MO").map((p) => p.id), findPeople(people, "").length, findPeople(people, "x")], [["1"], 2, []]);
});

test("it is read again after five minutes, or after something changed", () => {
  assert.deepEqual([isRecent(1000, 0, 200_000), isRecent(1000, 0, 400_000), isRecent(1000, 1500, 2000), isRecent(1000, 0, 500)], [true, false, false, false]);
});

test("an older backend has nothing assigned, and a name goes in the body", async () => {
  const calls: unknown[] = [];
  let answer = () => Response.json({ error: { code: "not_found", message: "no such endpoint" } }, { status: 404 });
  const source = httpPrSource({
    supabaseUrl: "https://x.test",
    getToken: async () => "t",
    fetch: (async (url: unknown, init: RequestInit) => {
      calls.push([init.method, String(url).replace("https://x.test/functions/v1", ""), init.body]);
      return answer();
    }) as typeof fetch,
  });
  assert.equal(await source.listAssigned(), null);
  answer = () => Response.json({ items: [] });
  await assert.rejects(source.listAssigned(), /unexpected/);
  answer = () => Response.json({ error: { code: "internal", message: "no" } }, { status: 500 });
  await assert.rejects(source.listAssigned(), { code: "internal" });
  answer = () => Response.json({ host: "h", name: "Mona Lisa" });
  await source.setJiraPerson({ owner: "up", repo: "notes-app" }, 'Mona "M" Lisa');
  assert.deepEqual([calls[0], calls.at(-1)], [["GET", "/projects/assigned", undefined], ["PUT", "/projects/up/notes-app/jira/me", '{"person":"Mona \\"M\\" Lisa"}']]);
});
