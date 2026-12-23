import { test } from "node:test";
import assert from "node:assert/strict";
import { httpPrSource } from "./http.ts";
import { addTickets, isNamedIn, ticketFacts, type TicketPage, workName } from "./tickets.ts";

const ticket = (key: string) => ({ key, url: "u", title: "T", state: "todo" as const, createdAt: "2026-12-01T00:00:00Z" });

test("what is said about a ticket", () => {
  assert.equal(ticketFacts({ state: "doing", assignee: "Mona Lisa" }), "In progress · Mona Lisa has it");
  assert.equal(ticketFacts({ state: "todo" }), "To do · nobody has it");
  assert.match(ticketFacts({}), /Not shown/);
  assert.deepEqual([workName({ number: 12 }), workName({ number: 12, ticket: { key: "WEB-12", host: "h" } })], ["Issue #12", "WEB-12"]);
});

test("a pull request belongs to a ticket only when its title has the whole key", () => {
  const pulls = [{ title: "[8.0] web-12: Dark mode" }, { title: "MYWEB-1, WEB-20" }];
  assert.deepEqual(["WEB-12", "WEB-1", "WEB-2", "WEB-20"].map((key) => isNamedIn(key, pulls)), [true, false, false, true]);
});

test("a ticket that is on two pages is shown once", () => {
  const page = (keys: string[], next?: string): TicketPage => ({ jira: null, tickets: keys.map(ticket), ...(next ? { next } : {}) });
  const both = addTickets(page(["WEB-3", "WEB-2"], "a"), page(["WEB-2", "WEB-1"]));
  assert.deepEqual([both.tickets.map((t) => t.key), both.next], [["WEB-3", "WEB-2", "WEB-1"], undefined]);
});

test("requests name the project, and an odd answer is refused", async () => {
  const calls: [string, string, unknown][] = [];
  let answer: unknown = { jira: null, tickets: [] };
  const source = httpPrSource({
    supabaseUrl: "https://x.test",
    getToken: async () => "t",
    fetch: (async (url: unknown, init: RequestInit) => {
      calls.push([init.method!, String(url).replace("https://x.test/functions/v1", ""), init.body && JSON.parse(String(init.body))]);
      return Response.json(answer);
    }) as typeof fetch,
  });
  const project = { owner: "up", repo: "notes-app" };
  await source.listTickets(project, { free: true, after: "a=" });
  await source.listTickets(project, {});
  answer = { jira: { host: "h", project: "WEB", url: "u" } };
  await source.connectJira(project, "https://h/browse/WEB-1");
  assert.deepEqual(calls, [
    ["GET", "/projects/up/notes-app/tickets?after=a%3D&filter=free", undefined],
    ["GET", "/projects/up/notes-app/tickets", undefined],
    ["PUT", "/projects/up/notes-app/jira", { url: "https://h/browse/WEB-1" }],
  ]);
  await assert.rejects(source.listTickets(project, {}), /unexpected/);
});
