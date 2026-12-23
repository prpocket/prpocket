import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError, GitHubRest } from "./index.ts";
import { toContributions, toPerson, toPullWork } from "./profile.ts";

/** Answers one after another, the last one again and again. */
function fake(...answers: unknown[]) {
  const bodies: { query: string; variables: Record<string, unknown> }[] = [];
  const doFetch = (async (_url: string, init: { body: string }) => {
    bodies.push(JSON.parse(init.body));
    return Response.json(answers[Math.min(bodies.length, answers.length) - 1]);
  }) as unknown as typeof fetch;
  return { bodies, client: new GitHubRest({ token: "t", fetch: doFetch, retryDelayMs: 0 }) };
}
const repo = (name: string, more = {}) => ({ name, owner: { login: "octocat" }, isPrivate: false, isFork: false, stargazerCount: 3, forkCount: 1, description: null, primaryLanguage: null, ...more });
const user = (more = {}) => ({ login: "octocat", name: "Mona Lisa", bio: "", websiteUrl: null, followers: { totalCount: 5 }, ...more });

test("a private repository is never part of a profile, wherever GitHub puts it", () => {
  const nodes = [repo("notes-app", { primaryLanguage: { name: "Rust", color: "#dea584" } }), repo("secret", { isPrivate: true }), repo("unclear", { isPrivate: undefined }), null];
  const person = toPerson(user({ pinnedItems: { nodes }, popular: { nodes }, recent: { totalCount: 9, nodes } }));
  for (const list of [person.pinned, person.popular, person.recent]) assert.deepEqual(list.map((r) => r.repo), ["notes-app"]);
  assert.deepEqual([person.pinned[0].language, person.pinned[0].color, person.repositories], ["Rust", "dea584", 9]);
  assert.ok(!("bio" in person) && !("starred" in person), "what is empty or unknown is left out");
});

test("only web addresses count as a website", () => {
  const of = (websiteUrl: string) => toPerson(user({ websiteUrl })).website;
  assert.equal(of("octocat.example/blog"), "https://octocat.example/blog");
  assert.equal(of("http://octocat.example"), "http://octocat.example");
  for (const bad of ["javascript:alert(1)", "mailto:mona@octocat.example", "just words", "https://github.com@evil.example", "https://"]) assert.equal(of(bad), undefined, bad);
});

test("a part the token may not read is left out, and the rest is asked for again", async () => {
  const { client, bodies } = fake({ data: { user: null }, errors: [{ type: "FORBIDDEN", path: ["user", "starredRepositories"] }] }, { data: { user: user() } });
  assert.equal((await client.getPerson("octocat"))?.name, "Mona Lisa");
  assert.match(bodies[0].query, /starredRepositories/);
  assert.doesNotMatch(bodies[1].query, /starredRepositories/);
  assert.match(bodies[1].query, /pinnedItems/);
  // Nothing that could be left out: an error, not a second try.
  const refused = fake({ data: { user: null }, errors: [{ type: "FORBIDDEN", path: ["user"] }] });
  await assert.rejects(refused.client.getPerson("octocat"), GitHubError);
  assert.equal(refused.bodies.length, 1);
  assert.equal(await fake({ data: { user: null }, errors: [{ type: "NOT_FOUND", path: ["user"] }] }).client.getPerson("hubot"), null);
});

const day = (date: string, contributionCount: number, contributionLevel = "NONE") => ({ date, contributionCount, contributionLevel });
const by = (isPrivate: boolean, totalCount: number) => ({ repository: { isPrivate }, contributions: { totalCount } });
const year = (more = {}) => ({
  contributionsCollection: {
    restrictedContributionsCount: 0, totalPullRequestReviewContributions: 4,
    contributionCalendar: { totalContributions: 20, weeks: [{ contributionDays: [day("2026-01-04", 0), day("2026-01-05", 12, "FOURTH_QUARTILE")] }, { contributionDays: [day("2026-01-11", 8, "SECOND_QUARTILE")] }] },
    commits: [by(false, 10)], issues: [], pulls: [], reviews: [by(false, 4)], ...more,
  },
});

test("private work is not in the totals, and the days say when they still hold some", () => {
  assert.deepEqual(toContributions(year()), { from: "2026-01-04", counts: [0, 12, 8], levels: "042", total: 20, reviews: 4, hasPrivate: false });
  const mixed = toContributions(year({ restrictedContributionsCount: 3, commits: [by(false, 10), by(true, 2)], reviews: [by(true, 1), by(false, 3)] }))!;
  assert.deepEqual([mixed.total, mixed.reviews, mixed.hasPrivate], [14, 3, true]);
  assert.equal(toContributions({ contributionsCollection: null }), null);
});

const merged = (name: string, stars = 1, isPrivate = false) => ({ repository: { ...repo(name), stargazerCount: stars, isPrivate } });
const found = (nodes: unknown[], issueCount: number, endCursor: string | null = null) =>
  ({ opened: { issueCount: 9 }, merged: { issueCount: 8 }, elsewhere: { issueCount, pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } });

test("merged pull requests are counted by project, over a few pages at most", async () => {
  const { client, bodies } = fake({ data: found([merged("a", 5), merged("b"), merged("b")], 700, "c1") }, { data: found([merged("c", 9), merged("secret", 1, true), {}], 700, "c2") });
  const work = await client.getPullWork("octocat", "2026-01-01", 2);
  assert.deepEqual(work.projects.map((p) => [p.repo, p.merged]), [["b", 2], ["c", 1], ["a", 1]]);
  assert.deepEqual([work.opened, work.merged, work.elsewhere, work.counted], [9, 8, 700, 4]);
  assert.deepEqual(bodies.map((b) => b.variables.after), [null, "c1"]);
  for (const search of ["opened", "merged", "elsewhere"]) assert.match(String(bodies[0].variables[search]), /is:public /);
  assert.match(String(bodies[0].variables.elsewhere), / -user:octocat /);
  assert.deepEqual(toPullWork([found([], 0)]).projects, []);
});

test("nothing but a name gets into a search", async () => {
  const { client, bodies } = fake({ data: found([], 0) });
  for (const login of ["octocat is:private", "a:b", ""]) await assert.rejects(client.getPullWork(login, "2026-01-01"));
  await assert.rejects(client.getPullWork("octocat", "2026-01-01 is:private"));
  assert.equal(bodies.length, 0);
});
