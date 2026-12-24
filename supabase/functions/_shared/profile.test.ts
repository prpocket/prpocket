import assert from "node:assert/strict";
import { test } from "node:test";
import { GitHubError } from "../../../packages/github/src/index.ts";
import type { ProfilePerson, ProfileRepo } from "../../../packages/github/src/profile.ts";
import { getMerged, getProfile, isMergedRoute, MAX_PROJECTS, type ProfileGitHub, profileRoute } from "./profile.ts";

const repo = (name: string, stars = 1): ProfileRepo => ({ owner: "octocat", repo: name, stars, forks: 0, isFork: false });
const person: ProfilePerson = { login: "Octocat", name: "Mona Lisa", pinned: [], popular: [repo("notes-app", 9), repo("empty", 0)], recent: [repo("ui-kit")] };
const contributions = { from: "2026-01-04", counts: [1], levels: "1", total: 1, reviews: 0, hasPrivate: false };
const projects = Array.from({ length: 20 }, (_, i) => ({ owner: "hubot", repo: `tool-${i}`, merged: 1, stars: 0 }));
const pulls = { opened: 30, merged: 25, elsewhere: 20, counted: 20, projects };

function world(more: Partial<ProfileGitHub> = {}) {
  const asked: unknown[] = [];
  const github: ProfileGitHub = {
    getPerson: async () => person,
    getContributions: async () => contributions,
    getPullWork: async (login, since) => (asked.push([login, since]), pulls),
    listPublicOrganizations: async () => ["prpocket"],
    ...more,
  };
  const deps = { github: async () => (asked.push("github"), github), now: () => Date.parse("2026-12-23T10:00:00Z") };
  return { asked, get: (login: string) => getProfile(deps, { login: "octocat" }, login) };
}
const fails = (status: number) => async () => { throw new GitHubError("no", status); };

test("a profile says whose it is, and shows the most starred when nothing is pinned", async () => {
  const { get, asked } = world();
  const mine = await get("octocat");
  assert.deepEqual([mine.isYou, mine.pinnedByStars, mine.pinned.map((r) => r.repo)], [true, true, ["notes-app"]]);
  assert.ok(!("popular" in mine));
  assert.deepEqual([mine.pulls?.projects.length, mine.pulls?.projectCount], [MAX_PROJECTS, 20]);
  assert.deepEqual(asked.at(-1), ["octocat", "2025-12-23"]);
  const pinned = await world({ getPerson: async () => ({ ...person, login: "hubot", pinned: [repo("bot", 0)] }) }).get("hubot");
  assert.deepEqual([pinned.isYou, pinned.pinnedByStars, pinned.pinned[0].repo], [false, false, "bot"]);
});

test("one part that fails is left out, and a sign-in that ended is not hidden", async () => {
  const log = console.error;
  console.error = () => undefined;
  try {
    const view = await world({ getContributions: fails(0), getPullWork: fails(502), listPublicOrganizations: fails(403) }).get("hubot");
    assert.deepEqual([view.name, "contributions" in view, "pulls" in view, "organizations" in view], ["Mona Lisa", false, false, false]);
    assert.ok(!("contributions" in (await world({ getContributions: async () => null }).get("hubot"))));
    await assert.rejects(world({ getContributions: fails(401) }).get("hubot"), { status: 401 });
    await assert.rejects(world({ getPerson: fails(502) }).get("hubot"), { status: 502 });
  } finally {
    console.error = log;
  }
});

test("what is no GitHub name is refused before GitHub is asked, and a name nobody has is not found", async () => {
  const { get, asked } = world();
  for (const bad of ["", "a b", "-a", "a:b", "a/b", "..", "%6Fctocat", "dependabot[bot]", "a".repeat(40)]) await assert.rejects(get(bad), { code: "invalid_request" }, bad);
  assert.deepEqual(asked, []);
  await assert.rejects(world({ getPerson: async () => null }).get("nobody"), { code: "not_found" });
});

test("a request says whose profile it is for", () => {
  const route = (path: string) => profileRoute(`https://backend.example/functions/v1${path}?x=1`);
  assert.deepEqual(route("/me/profile"), { login: null });
  assert.deepEqual(route("/me/people/notifications"), { login: "notifications" });
  for (const other of ["/me", "/me/notifications", "/me/people", "/me/people/a/b"]) assert.equal(route(other), undefined, other);
});

test("what was merged lately is the user's own, from the last 30 days", async () => {
  const asked: unknown[] = [];
  const deps = {
    github: async () => ({ listMergedLately: async (...about: [string, string]) => (asked.push(about), { pulls: [], total: 0 }) }),
    now: () => Date.parse("2026-12-24T10:00:00Z"),
  };
  assert.deepEqual(await getMerged(deps, { login: "octocat" }), { pulls: [], total: 0 });
  await assert.rejects(getMerged(deps, { login: "octocat is:private" }), { code: "invalid_request" });
  assert.deepEqual(asked, [["octocat", "2026-11-24"]]);
  const at = (path: string) => isMergedRoute(`https://backend.example/functions/v1${path}?x=1`);
  assert.deepEqual([at("/me/merged"), at("/me"), at("/me/people/merged"), at("/me/merged/x")], [true, false, false, false]);
});
