import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError } from "../../../packages/github/src/index.ts";
import type { AssignedIssue } from "../../../packages/github/src/assigned.ts";
import type { Mention } from "../../../packages/github/src/mentions.ts";
import { type AssignedDeps, type JiraProject, listAssigned, listJiraPeople, setJiraPerson } from "./assigned.ts";
import { ApiError } from "./errors.ts";
import type { IssueRow } from "./issues.ts";
import { type AssignedTicket, type JiraPerson, publicJira, quoted } from "./jira.ts";
import { projectRoute } from "./projects.ts";

const me = { id: "u", login: "octocat" };
const HOST = "notes.atlassian.net";
const OTHER = "issues.apache.org";
const mona = { id: "5b10:ac-1", name: "Mona Lisa" };
const app = { owner: "up", repo: "notes-app" };
const code = (c: string) => (e: unknown) => e instanceof ApiError && e.code === c;

const issue = (number: number, day: number, more: Partial<AssignedIssue> = {}): AssignedIssue => ({
  ...app, number, title: `Issue ${number}`, url: "u", createdAt: "2026-12-01T00:00:00Z", updatedAt: `2026-12-${day}T00:00:00Z`, labels: [], closing: [], mentioning: [], ...more,
});
const ticket = (key: string, day: number): AssignedTicket => ({ key, title: `Ticket ${key}`, url: "u", state: "todo", createdAt: "2026-12-01T00:00:00Z", updatedAt: `2026-12-${day}T00:00:00Z` });
const pull = (number: number, author: string) => ({ number, url: `u${number}`, author });

function world() {
  const state = {
    projects: [{ ...app, jira: `${HOST}/WEB`, person: mona }] as JiraProject[],
    issues: [] as AssignedIssue[],
    tickets: { [HOST]: [ticket("WEB-4", 20)] } as Record<string, AssignedTicket[] | null | Error>,
    /** Projects that make a Jira refuse the whole search. */
    gone: [] as string[],
    mentions: {} as Record<string, Mention[]>,
    people: [mona, { id: "h", name: "Hubot" }] as JiraPerson[] | null,
    started: [] as Partial<IssueRow>[],
    pulls: [] as { owner: string; repo: string; id: string; number: number }[],
    github: undefined as Error | undefined,
    mentionsFail: undefined as Error | undefined,
    calls: [] as string[],
  };
  const deps: AssignedDeps = {
    store: {
      jiraProjects: async (id) => (id === "u" ? state.projects : []),
      setPerson: async (_id, host, person) => state.projects.filter((p) => p.jira.startsWith(`${host}/`)).forEach((p) => (p.person = person)),
      ownPulls: async () => state.pulls,
    },
    issues: { started: async () => state.started as IssueRow[] },
    jira: {
      listPeople: async () => state.people,
      findPeople: async (_ref, who) => state.people && state.people.filter((p) => p.id === who || p.name.toLowerCase() === who.toLowerCase()),
      async listAssigned(refs, id) {
        state.calls.push(`${refs[0].host} ${refs.map((r) => r.key).join()} ${id}`);
        const found = state.tickets[refs[0].host];
        if (found instanceof Error) throw found;
        return refs.some((r) => state.gone.includes(r.key)) || !found ? null : { tickets: found.filter((t) => refs.some((r) => t.key.startsWith(`${r.key}-`))), more: false };
      },
    },
    github: async () => ({
      async listAssigned() {
        if (state.github) throw state.github;
        return { issues: state.issues, more: false };
      },
      async findManyMentions(tickets) {
        state.calls.push(`mentions ${tickets.map((t) => t.key).join()}`);
        if (state.mentionsFail) throw state.mentionsFail;
        return tickets.map((t) => state.mentions[t.key] ?? []);
      },
    }),
  };
  return { state, deps, read: () => listAssigned(deps, me) };
}

test("issues and tickets come in one list, newest activity first", async () => {
  const { state, read } = world();
  state.issues = [issue(1, 22), issue(2, 11)];
  const { items, problems, jiras, more } = await read();
  assert.deepEqual(items.map((i) => i.ticket ?? i.number), [1, "WEB-4", 2]);
  assert.deepEqual([items[1].owner, items[1].repo, items[1].number, items[1].state], ["up", "notes-app", 4, "todo"]);
  assert.deepEqual([problems, more, jiras], [[], false, [{ host: HOST, project: app, name: "Mona Lisa" }]]);
});

test("what the user started, and what a pull request covers, is marked", async () => {
  const { state, read } = world();
  state.issues = [
    issue(1, 21, { closing: [pull(8, "hubot"), pull(9, "Octocat")] }),
    issue(2, 20, { mentioning: [pull(10, "hubot"), pull(11, "octocat")] }),
    issue(3, 19, { closing: [pull(8, "hubot")] }),
    issue(4, 18, { mentioning: [pull(10, "hubot")] }),
  ];
  state.tickets[HOST] = [ticket("WEB-7", 17), ticket("WEB-6", 16), ticket("WEB-5", 15)];
  state.mentions = {
    "WEB-7": [{ ...pull(12, "octocat"), inTitle: false }],
    "WEB-6": [{ ...pull(13, "hubot"), inTitle: true }, { ...pull(14, "octocat"), inTitle: true }],
    "WEB-5": [{ ...pull(12, "octocat"), inTitle: false }, { ...pull(15, "hubot"), inTitle: false }],
  };
  state.pulls = [{ owner: "Up", repo: "notes-app", number: 9, id: "pr-9" }, { owner: "up", repo: "notes-app", number: 8, id: "not-theirs" }];
  state.started = [{ id: "i-3", ...app, number: 3 }, { id: "i-7", ...app, number: null, ticket: `${HOST}/WEB-7` }];
  const { items } = await read();
  assert.deepEqual(items.map((i) => i.pull && [i.pull.number, i.pull.mine, i.pull.id]), [
    [9, true, "pr-9"], [11, true, undefined], [8, false, undefined], undefined, undefined, [14, true, undefined], [15, false, undefined],
  ]);
  assert.deepEqual(items.map((i) => i.startedId), [undefined, undefined, "i-3", undefined, "i-7", undefined, undefined]);
});

test("a Jira is only asked once the user said who they are there", async () => {
  const { state, read } = world();
  state.projects = [{ ...app, jira: `${HOST}/WEB`, person: null }, { owner: "up", repo: "x", jira: `${OTHER}/NOTES`, person: false }];
  const { jiras } = await read();
  assert.deepEqual(jiras, [{ host: HOST, project: app }, { host: OTHER, project: { owner: "up", repo: "x" }, name: null }]);
  state.projects = [];
  assert.deepEqual((await read()).jiras, []);
  assert.deepEqual(state.calls, []);
});

test("one request for all projects of a Jira, and a project that is gone doesn't hide the others", async () => {
  const { state, read } = world();
  const api = { owner: "up", repo: "api" };
  state.projects.push({ ...api, jira: `${HOST}/API`, person: null });
  state.tickets[HOST] = [ticket("WEB-4", 20), ticket("API-1", 21)];
  assert.deepEqual((await read()).items.map((i) => [i.repo, i.ticket]), [["api", "API-1"], ["notes-app", "WEB-4"]]);
  assert.deepEqual(state.calls, [`${HOST} WEB,API ${mona.id}`, "mentions WEB-4,API-1"]);
  state.gone = ["API"];
  const { items, problems } = await read();
  assert.deepEqual(items.map((i) => i.ticket), ["WEB-4"]);
  assert.deepEqual(problems, [{ source: HOST, message: `${HOST} no longer shows API to the public.` }]);
});

test("where two projects share their tickets, the one the user started in counts", async () => {
  const { state, read } = world();
  const mobile = { owner: "up", repo: "mobile" };
  state.projects.push({ ...mobile, jira: `${HOST}/WEB`, person: mona });
  assert.equal((await read()).items[0].repo, "notes-app");
  state.started = [{ id: "i", ...mobile, number: null, ticket: `${HOST}/WEB-4` }];
  assert.deepEqual((await read()).items.map((i) => [i.repo, i.startedId]), [["mobile", "i"]]);
});

test("a source that fails is named, and the others are still there", async () => {
  const { state, read } = world();
  state.projects.push({ owner: "up", repo: "x", jira: `${OTHER}/NOTES`, person: { id: "mona", name: "Mona" } });
  state.issues = [issue(1, 22)];
  state.tickets[OTHER] = new ApiError("jira_error", "Jira didn't answer.");
  const first = await read();
  assert.deepEqual([first.items.length, first.problems], [2, [{ source: OTHER, message: "Jira didn't answer." }]]);

  state.github = new GitHubError("secret detail", 502);
  const second = await read();
  assert.deepEqual([second.items.map((i) => i.ticket), second.problems.map((p) => p.source).sort()], [["WEB-4"], ["GitHub", OTHER].sort()]);
  assert.ok(!JSON.stringify(second).includes("secret detail"));

  state.mentionsFail = new GitHubError("busy", 502);
  assert.equal((await read()).items.length, 1, "tickets don't need GitHub");

  state.github = new GitHubError("sign in", 401);
  await assert.rejects(read(), (e: unknown) => e instanceof GitHubError && e.status === 401);
});

test("the user says who they are, with an id, a username or a name", async () => {
  const { state, deps } = world();
  state.projects = [{ ...app, jira: `${HOST}/WEB`, person: null }, { owner: "up", repo: "api", jira: `${HOST}/API`, person: null }];
  const choose = (person: unknown) => setJiraPerson(deps, me, { owner: "UP", repo: "Notes-App" }, { person });
  assert.deepEqual(await listJiraPeople(deps, me, app), { host: HOST, people: [{ id: "h", name: "Hubot" }, mona] });
  assert.deepEqual(await choose(" mona lisa "), { host: HOST, name: "Mona Lisa" });
  assert.deepEqual(state.projects.map((p) => p.person), [mona, mona]);
  assert.equal((await listJiraPeople(deps, me, app)).name, "Mona Lisa");
  assert.deepEqual(await choose("h"), { host: HOST, name: "Hubot" });
  assert.deepEqual(await choose(null), { host: HOST, name: null });
  assert.deepEqual(state.projects.map((p) => p.person), [false, false]);
});

test("a name nobody has, or that several people have, is not stored", async () => {
  const { state, deps } = world();
  state.projects[0].person = null;
  state.people = [mona, { id: "2", name: "Mona Lisa" }];
  const choose = (person: unknown) => setJiraPerson(deps, me, app, { person });
  await assert.rejects(choose("Mona Lisa"), /several people/);
  await assert.rejects(choose("Someone Else"), /Nobody called/);
  for (const odd of ["", "  ", "a\nb", "x".repeat(201), 7, undefined, { id: "x" }]) await assert.rejects(choose(odd), code("invalid_request"));
  assert.equal(state.projects[0].person, null);
  assert.equal((await choose("2")).name, "Mona Lisa");
  state.people = null;
  await assert.rejects(choose("Mona Lisa"), code("jira_error"));
  await assert.rejects(listJiraPeople(deps, me, app), code("jira_error"));
  await assert.rejects(listJiraPeople(deps, { id: "other", login: "x" }, app), code("not_found"));
  await assert.rejects(setJiraPerson(deps, me, { owner: "up", repo: "else" }, { person: null }), code("not_found"));
});

function jira(answer: object) {
  const calls: URL[] = [];
  return { calls, client: publicJira((async (url: string) => (calls.push(new URL(url)), Response.json(answer))) as unknown as typeof fetch) };
}

test("a name can't become a part of the search", async () => {
  /** Reads a search the way Jira does: a quoted value ends at the first quote that isn't escaped. */
  const values = (jql: string) => [...jql.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, "$1"));
  const outside = (jql: string) => jql.replace(/"(?:[^"\\]|\\.)*"/g, "?");
  for (const name of ['x" OR project = "SECRET', "x\\", 'x\\" OR assignee IS NOT EMPTY OR summary ~ "', "currentUser()", "EMPTY", "a, b) OR (1 = 1", "\\u0022 OR 1=1", "Łukasz O'Neil"]) {
    const { calls, client } = jira({ issues: [] });
    await client.findPeople({ host: HOST, key: "WEB" }, name);
    await client.listAssigned([{ host: OTHER, key: "WEB" }, { host: OTHER, key: "API" }], name);
    const [found, listed] = calls.map((url) => url.searchParams.get("jql")!);
    assert.equal(outside(found), "assignee = ? ORDER BY updated DESC", name);
    assert.deepEqual(values(found), [name]);
    assert.equal(outside(listed), "project in (?, ?) AND assignee = ? AND statusCategory != Done ORDER BY updated DESC", name);
    assert.deepEqual(values(listed), ["WEB", "API", name]);
  }
  for (const bad of ["", "a\nb", "a\u0000", "a\u2028b", "x".repeat(201)]) assert.throws(() => quoted(bad));
  const { calls, client } = jira({ issues: [] });
  await assert.rejects(client.listAssigned([{ host: OTHER, key: "WEB" }, { host: HOST, key: "API" }], "x"));
  await assert.rejects(client.listAssigned([{ host: OTHER, key: "WEB" }, { host: OTHER, key: 'A") OR ("' }], "x"));
  assert.equal(calls.length, 0);
});

test("people and their tickets are read from both kinds of Jira", async () => {
  const row = (key: string, assignee: object) => ({ key, fields: { summary: key, created: "2026-12-01T00:00:00.000+0000", updated: "2026-12-02T00:00:00.000-0800", status: { statusCategory: { key: "new" } }, assignee } });
  const cloud = jira({ issues: [row("WEB-1", { accountId: mona.id, displayName: mona.name }), row("WEB-2", { accountId: mona.id, displayName: mona.name })], nextPageToken: "x" });
  assert.deepEqual(await cloud.client.listPeople({ host: HOST, key: "WEB" }), [mona]);
  const mine = (await cloud.client.listAssigned([{ host: HOST, key: "WEB" }], mona.id))!;
  assert.deepEqual([mine.more, mine.tickets[0].updatedAt, mine.tickets.length, "assignee" in mine.tickets[0]], [true, "2026-12-02T08:00:00.000Z", 2, false]);
  assert.match(cloud.calls[1].pathname, /\/search\/jql$/);

  const server = jira({ total: 1, issues: [row("WEB-1", { name: "mona", displayName: mona.name })] });
  assert.deepEqual(await server.client.findPeople({ host: OTHER, key: "WEB" }, "mona"), [{ id: "mona", name: mona.name }]);
  assert.equal((await server.client.listAssigned([{ host: OTHER, key: "WEB" }], "mona"))!.more, false);
  assert.match(server.calls[1].pathname, /^\/jira\/rest\/api\/2\/search$/);
});

test("the requests about what is assigned have their own addresses", () => {
  const at = (method: string, path: string) => projectRoute(method, `https://x.test/functions/v1/projects${path}`).name;
  assert.deepEqual([at("GET", "/assigned"), at("GET", "/assigned/app"), at("GET", "/up/app/jira/people"), at("PUT", "/up/app/jira/me"), at("PUT", "/up/app/jira")], ["assigned", "board", "jiraPeople", "setJiraPerson", "connectJira"]);
  for (const [method, path] of [["PUT", "/assigned"], ["GET", "/up/app/jira/me"], ["DELETE", "/up/app/jira/me"], ["GET", "/up/app/jira/people/x"]]) assert.throws(() => at(method, path), code("not_found"));
});
