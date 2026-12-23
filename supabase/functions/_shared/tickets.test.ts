import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import type { Jira, Ticket, TicketCard } from "./jira.ts";
import { projectRoute } from "./projects.ts";
import { connectJira, disconnectJira, jiraIn, linkedTickets, listTickets, openTicket, prTickets, readTicket } from "./tickets.ts";

const me = { id: "u", login: "octocat" };
const HOST = "notes.atlassian.net";
const app = { owner: "up", repo: "notes-app" };
const code = (c: string) => (e: unknown) => e instanceof ApiError && e.code === c;
const card = (key: string, more: Partial<TicketCard> = {}): TicketCard => ({ key, url: `https://${HOST}/browse/${key}`, title: "Dark mode", state: "todo", createdAt: "2026-12-01T00:00:00Z", ...more });
const link = (key: string) => `https://${HOST}/browse/${key}`;
const merged = (title: string, body = "") => ({ title, body, baseBranch: "dev", isBot: false });

function world() {
  const state = {
    jira: null as string | null | undefined,
    pulls: [merged("WEB-1: a", link("WEB-1")), merged("WEB-2: b", link("WEB-2"))],
    down: false,
    isPublic: true,
    reads: 0,
    visits: [] as unknown[],
  };
  const up = <T>(answer: T): T | null => {
    if (state.down) throw new ApiError("jira_error", "Jira didn't answer.");
    return state.isPublic ? answer : null;
  };
  const jira: Jira = {
    findProject: async ({ key }) => up(key),
    getCard: async ({ key }) => up(card(key)),
    getTicket: async ({ key }): Promise<Ticket | null> => up({ ...card(key, { assignee: "Mona Lisa" }), body: "b", author: "Hubot", comments: [], totalComments: 0 }),
    listOpen: async ({ key }, { free }) => up({ tickets: [card(`${key}-9`)], next: free ? "free" : "all" }),
  };
  const deps = {
    store: {
      jiraOf: async (user: string) => (user === "u" ? state.jira : undefined),
      setJira: async (_u: string, _p: unknown, jira: string) => void (state.jira = jira),
    },
    jira,
    github: async () => ({ listMergedPulls: async () => (state.reads++, state.pulls) }),
    issues: { visit: async (_u: string, row: unknown) => (state.visits.push(row), "the-id") },
  };
  return { state, deps, jira };
}

test("a project's Jira is found once, from what was merged, and then remembered", async () => {
  const { state, deps } = world();
  const { jira, tickets, next } = await listTickets(deps, me, app, null, null);
  assert.deepEqual(jira, { host: HOST, project: "WEB", url: link("WEB") });
  assert.deepEqual([tickets[0].key, next, state.jira], ["WEB-9", "all", `${HOST}/WEB`]);
  assert.equal((await listTickets(deps, me, app, null, "free")).next, "free");
  assert.equal(state.reads, 1);
  await assert.rejects(listTickets(deps, me, app, null, "mine"), code("invalid_request"));
  await assert.rejects(listTickets(deps, { id: "other", login: "x" }, app, null, null), code("not_found"));
});

test("a stray link is not a project's Jira", () => {
  assert.deepEqual(jiraIn([merged("WEB-1: a", link("WEB-1")), merged("WEB-2: b"), merged("Fix", link("OTHER-1"))]), { host: HOST, key: "WEB" });
  assert.equal(jiraIn([merged("Work around", link("OTHER-1")), merged("Again", link("OTHER-1"))]), null);
  assert.equal(jiraIn([merged("UTF-8 names"), merged("UTF-8 paths")]), null);
  assert.equal(jiraIn([merged("WEB-1: a", link("WEB-1"))]), null);
});

test("nothing is remembered when no public Jira was found", async () => {
  for (const change of [{ isPublic: false }, { down: true }, { pulls: [] }]) {
    const { state, deps } = world();
    Object.assign(state, change);
    assert.deepEqual(await listTickets(deps, me, app, null, null), { jira: null, tickets: [] });
    assert.equal(state.jira, null);
  }
});

test("the user can connect a Jira, change it, and say there is none", async () => {
  const { state, deps } = world();
  assert.equal((await connectJira(deps, me, app, { url: link("MX-4") })).jira.project, "MX");
  assert.equal(state.jira, `${HOST}/MX`);
  await assert.rejects(connectJira(deps, me, app, { url: "https://evil.test/browse/MX-4" }), code("invalid_request"));
  state.isPublic = false;
  await assert.rejects(connectJira(deps, me, app, { url: link("SECRET-4") }), code("invalid_request"));
  assert.equal(state.jira, `${HOST}/MX`);
  state.isPublic = true;
  await disconnectJira(deps, me, app);
  assert.deepEqual(await listTickets(deps, me, app, null, null), { jira: null, tickets: [] });
  assert.equal(state.reads, 0, "it isn't looked for again");
  state.jira = undefined;
  await assert.rejects(connectJira(deps, me, app, { url: link("MX-4") }), code("not_found"));
});

test("only tickets of the project's own Jira can be opened", async () => {
  const { state, deps } = world();
  await assert.rejects(openTicket(deps, me, app, "WEB-9"), code("not_found"));
  state.jira = `${HOST}/WEB`;
  for (const key of ["MX-1", "web-9", "WEB-9/..", "WEB"]) await assert.rejects(openTicket(deps, me, app, key), code("not_found"), key);
  assert.deepEqual(await openTicket(deps, me, app, "WEB-9"), { id: "the-id" });
  assert.deepEqual(state.visits, [{ ...app, number: null, ticket: `${HOST}/WEB-9`, title: "Dark mode", url: link("WEB-9") }]);
});

test("a ticket says who has it and which open pull requests are about it", async () => {
  const { state, jira } = world();
  const mentions = [{ number: 1, url: "u1", author: "Octocat", inTitle: true }, { number: 2, url: "u2", author: "octocat", inTitle: false }, { number: 3, url: "u3", author: "hubot", inTitle: false }];
  const github = { getDefaultBranch: async () => "dev", findMentions: async () => mentions };
  const row = { ...app, ticket: `${HOST}/WEB-9`, title: "Stored title", url: link("WEB-9") };
  const read = await readTicket(jira, github, row, "octocat");
  assert.deepEqual([read.number, read.title, read.open, read.assignees, read.ticket], [9, "Dark mode", true, ["Mona Lisa"], { key: "WEB-9", host: HOST, state: "todo", assignee: "Mona Lisa" }]);
  assert.deepEqual(read.pulls.map((p) => p.number), [1, 3], "the user's other pull request only mentions it");

  state.down = true;
  const kept = await readTicket(jira, { ...github, findMentions: async () => { throw new GitHubError("busy", 502); } }, row, "octocat");
  assert.deepEqual([kept.title, kept.pulls, kept.ticket.problem], ["Stored title", [], "Jira didn't answer."]);
  await assert.rejects(readTicket(jira, { ...github, findMentions: async () => { throw new GitHubError("bad token", 401); } }, row, "octocat"), GitHubError);
});

test("a pull request shows the ticket in its title first, and only tickets whose Jira is known", async () => {
  const both = linkedTickets({ title: "WEB-2: use UTF-8", body: `${link("MX-1")} ${link("WEB-1")}` }, null);
  assert.deepEqual(both.map((t) => [t.key, t.main]), [["WEB-2", true], ["MX-1", false], ["WEB-1", false]]);
  assert.deepEqual(linkedTickets({ title: "WEB-2: x", body: null }, null), []);
  assert.deepEqual(linkedTickets({ title: "WEB-2: x" }, { host: HOST, key: "WEB" }), [{ host: HOST, key: "WEB-2", main: true }]);

  const { state, deps } = world();
  state.jira = undefined;
  const github = async () => ({ getPull: async () => ({ title: "WEB-2: x", body: link("WEB-2") }) as never });
  const read = () => prTickets({ ...deps, github }, me, { ...app, number: 7 });
  assert.deepEqual((await read()).tickets, [{ key: "WEB-2", url: link("WEB-2"), title: "Dark mode", state: "todo", main: true }]);
  state.down = true;
  assert.deepEqual((await read()).tickets, [{ key: "WEB-2", url: link("WEB-2"), main: true }]);
});

test("routes", () => {
  const base = "https://x.test/functions/v1/projects/up/app";
  const at = { owner: "up", repo: "app" };
  assert.deepEqual(projectRoute("GET", `${base}/tickets?filter=free&after=a`), { name: "tickets", ...at, after: "a", filter: "free" });
  assert.deepEqual(projectRoute("POST", `${base}/tickets/WEB-1`), { name: "openTicket", ...at, key: "WEB-1" });
  assert.deepEqual(projectRoute("PUT", `${base}/jira`), { name: "connectJira", ...at });
  assert.deepEqual(projectRoute("DELETE", `${base}/jira`), { name: "disconnectJira", ...at });
  for (const [method, path] of [["POST", "/tickets"], ["GET", "/tickets/WEB-1"], ["POST", "/tickets/WEB-1/x"], ["GET", "/jira"]]) assert.throws(() => projectRoute(method, base + path), code("not_found"));
});
