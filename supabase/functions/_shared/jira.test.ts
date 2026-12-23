import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "./errors.ts";
import { browseUrl, isHost, keysIn, parseRef, projectLink, publicJira, ticketLinks, toMarkdown } from "./jira.ts";

const code = (c: string) => (e: unknown) => e instanceof ApiError && e.code === c;
const HOST = "notes.atlassian.net";

function jira(answer: (url: URL) => Response) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url: new URL(url), init });
    return answer(new URL(url));
  }) as unknown as typeof fetch;
  return { calls, jira: publicJira(fetcher) };
}
const issue = (key: string, fields: object = {}) => ({
  key,
  fields: { summary: `About ${key}`, created: "2026-12-18T08:50:57.154-0800", assignee: null, status: { name: "Zu erledigen", statusCategory: { key: "new" } }, ...fields },
});

test("only Atlassian's addresses and Apache's server are ever contacted", async () => {
  for (const good of [HOST, "a.jira.com", "issues.apache.org"]) assert.ok(isHost(good), good);
  for (const bad of [
    "atlassian.net", "jira.com", "a.b.atlassian.net", "atlassian.net.evil.test", "evilatlassian.net", "-a.jira.com", "a.jira.com.", "a.jira.com:8080", "u@a.jira.com",
    "apache.org", "x.issues.apache.org", "localhost", "127.0.0.1", "[::1]", "169.254.169.254", "", "NOTES.ATLASSIAN.NET", `${HOST}\n`,
  ]) assert.ok(!isHost(bad), bad);

  const { calls, jira: client } = jira(() => Response.json({}));
  for (const ref of [{ host: "evil.test", key: "WEB-1" }, { host: HOST, key: "../../secret" }, { host: HOST, key: "WEB-1?x=" }, { host: HOST, key: "web-1" }, { host: `${HOST}/x`, key: "WEB-1" }]) {
    await assert.rejects(client.getCard(ref), ref.key);
  }
  assert.equal(calls.length, 0);
  assert.throws(() => parseRef("evil.test/WEB"));
  assert.throws(() => parseRef(`${HOST}/WEB/x`));
  assert.equal(browseUrl({ host: "issues.apache.org", key: "NOTES-1" }), "https://issues.apache.org/jira/browse/NOTES-1");
});

test("requests carry no credentials and follow no redirect, and a sign-in page means it isn't public", async () => {
  const { calls, jira: client } = jira(() => new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/" } }));
  assert.equal(await client.getCard({ host: HOST, key: "WEB-1" }), null);
  const [{ url, init }] = calls;
  assert.equal(`${url.origin}${url.pathname}`, `https://${HOST}/rest/api/2/issue/WEB-1`);
  assert.equal(init.redirect, "manual");
  assert.ok(!Object.keys(init.headers!).some((h) => /auth|cookie/i.test(h)));
});

test("a missing ticket is null, and trouble with Jira is an error the user can act on", async () => {
  const ask = (answer: () => Response) => jira(answer).jira.getCard({ host: HOST, key: "WEB-1" });
  for (const status of [400, 401, 403, 404]) assert.equal(await ask(() => new Response("no", { status })), null);
  await assert.rejects(ask(() => new Response("no", { status: 503 })), code("jira_error"));
  await assert.rejects(ask(() => new Response("<html>")), code("jira_error"));
  await assert.rejects(ask(() => new Response("x".repeat(2_100_000))), code("jira_error"));
  await assert.rejects(ask(() => { throw new TypeError("offline"); }), code("jira_error"));
  await assert.rejects(ask(() => new Response("", { status: 429, headers: { "Retry-After": "7" } })), (e: unknown) => code("rate_limited")(e) && (e as ApiError).retryAfter === 7);
});

test("a ticket's state comes from the category, not from the name", async () => {
  const state = async (key: string) => (await jira(() => Response.json(issue("WEB-1", { status: { name: "Fertig", statusCategory: { key } } }))).jira.getCard({ host: HOST, key: "WEB-1" }))!.state;
  assert.deepEqual([await state("new"), await state("indeterminate"), await state("done"), await state("odd")], ["todo", "doing", "done", "todo"]);
});

test("a ticket comes with its newest comments, oldest first, in Markdown", async () => {
  const comment = (id: string, displayName: string) => ({ id, author: { displayName }, body: "*Yes*", created: "2026-12-19T10:00:00.000+0000" });
  const { jira: client } = jira((url) =>
    url.pathname.endsWith("/comment")
      ? Response.json({ total: 40, comments: [comment("2", "ASF GitHub Bot"), comment("1", "Mona Lisa")] })
      : Response.json(issue("WEB-1", { description: "{{x}} breaks", reporter: { displayName: "Hubot" }, assignee: { displayName: "Mona Lisa" } })));
  const ticket = (await client.getTicket({ host: HOST, key: "WEB-1" }))!;
  assert.deepEqual([ticket.body, ticket.author, ticket.assignee, ticket.createdAt, ticket.totalComments], ["`x` breaks", "Hubot", "Mona Lisa", "2026-12-18T16:50:57.154Z", 40]);
  assert.deepEqual(ticket.comments.map((c) => [c.author, c.isBot, c.body, c.at]), [
    ["Mona Lisa", false, "**Yes**", "2026-12-19T10:00:00.000Z"],
    ["ASF GitHub Bot", true, "**Yes**", "2026-12-19T10:00:00.000Z"],
  ]);
  assert.equal(ticket.comments[0].url, `https://${HOST}/browse/WEB-1?focusedCommentId=1`);
});

test("open tickets are listed page by page, on both kinds of Jira", async () => {
  const cloud = jira(() => Response.json({ issues: [issue("WEB-2")], nextPageToken: "abc=" }));
  const first = (await cloud.jira.listOpen({ host: HOST, key: "WEB" }, { after: null, free: true }))!;
  assert.deepEqual([first.tickets[0].key, first.next, first.total], ["WEB-2", "abc=", undefined]);
  assert.equal(cloud.calls[0].url.pathname, "/rest/api/2/search/jql");
  assert.equal(cloud.calls[0].url.searchParams.get("jql"), 'project = "WEB" AND statusCategory != Done AND assignee IS EMPTY ORDER BY created DESC');
  await cloud.jira.listOpen({ host: HOST, key: "WEB" }, { after: "abc=", free: false });
  assert.equal(cloud.calls[1].url.searchParams.get("nextPageToken"), "abc=");
  assert.ok(!cloud.calls[1].url.searchParams.get("jql")!.includes("assignee"));

  const server = jira((url) => Response.json({ startAt: Number(url.searchParams.get("startAt") ?? 0), total: 3, issues: url.searchParams.has("startAt") ? [issue("NOTES-1")] : [issue("NOTES-3"), issue("NOTES-2")] }));
  const ref = { host: "issues.apache.org", key: "NOTES" };
  const page = (await server.jira.listOpen(ref, { after: null, free: false }))!;
  assert.deepEqual([page.next, page.total, server.calls[0].url.pathname], ["2", 3, "/jira/rest/api/2/search"]);
  assert.equal((await server.jira.listOpen(ref, { after: "2", free: false }))!.next, undefined);
  await assert.rejects(server.jira.listOpen(ref, { after: "2&jql=x", free: false }), code("invalid_request"));
});

test("links are read from descriptions and from what the user pastes", () => {
  const text = `Fixes https://${HOST}/browse/WEB-12, see [this](https://ISSUES.apache.org/jira/browse/NOTES-3) and https://${HOST}/browse/WEB-12.
    <!-- https://${HOST}/browse/WEB-99 --> https://${HOST}/browse/WEB-XXX https://evil.test/browse/WEB-1 https://issues.apache.org/browse/NOTES-4 https://${HOST}@evil.test/browse/WEB-5`;
  assert.deepEqual(ticketLinks(text), [{ host: HOST, key: "WEB-12" }, { host: "issues.apache.org", key: "NOTES-3" }]);
  assert.deepEqual(keysIn("[8.0] WEB-12, MX_2-4: use UTF-8 not web-3 or A-1"), ["WEB-12", "MX_2-4", "UTF-8"]);
  const web = { host: HOST, key: "WEB" };
  for (const pasted of [`https://${HOST}/browse/WEB-12`, ` ${HOST}/browse/web-12?x=1 `, `https://${HOST}/browse/WEB`, `https://${HOST}/jira/software/c/projects/WEB/boards/1`, `https://${HOST}/secure/RapidBoard.jspa?rapidView=1&projectKey=WEB`]) {
    assert.deepEqual(projectLink(pasted), web, pasted);
  }
  for (const pasted of ["", "WEB-12", `https://${HOST}`, "https://evil.test/browse/WEB-12", "file:///browse/WEB-12", `https://${HOST}/browse/%2e%2e`]) assert.equal(projectLink(pasted), null, pasted);
});

test("Jira's markup becomes Markdown", () => {
  const cases: [string, string][] = [
    ["h2. Steps\r\n# one\r\n## deeper\r\n# two\r\n\r\n* *Bold* start\r\n** nested", "## Steps\n1. one\n  - deeper\n2. two\n\n- **Bold** start\n  - nested"],
    ["{code:java|title=A.java}\nList<String> *a*;\n{code}", "```java\nList<String> *a*;\n```"],
    ["{noformat}a ``` b{noformat}", "````\na ``` b\n````"],
    ["Use {{ls *}} and List<String> of Map<String, List<X>>", "Use `ls *` and List`<String>` of Map`<String, List<X>>`"],
    ["[Site|https://a.test/x(1)] [https://a.test] [https://a.test|https://a.test|smart-link] [WEB-1] [Cashiers]", "[Site](https://a.test/x(1%29) https://a.test https://a.test [WEB-1] [Cashiers]"],
    ["{quote}\none\ntwo\n{quote}\nbq. three", "> one\n> two\n\n> three"],
    ["!shot one.png! !a.png|width=3! {color:red}hot{color} [~accountid:1] \\{x\\}", "!shot one.png! (image: a.png) hot (someone) {x}"],
    ["||a||b||\n|1|2|", "|a|b|\n|1|2|"],
    ["2 * 3 * 4 and {code} left open", "2 * 3 * 4 and  left open"],
  ];
  for (const [markup, markdown] of cases) assert.equal(toMarkdown(markup), markdown);
  assert.equal(toMarkdown(null), "");
});
