import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError, type FoundPull } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import { addProject, getBoard, listIssues, listProjects, MAX_PROJECTS, openPull, type ProjectDeps, type ProjectRef, projectRoute, removeProject } from "./projects.ts";

const me = { id: "user-a", login: "me" };
const code = (c: string) => (e: unknown) => e instanceof ApiError && e.code === c;

function world() {
  const state = {
    projects: [] as ProjectRef[],
    reviewed: [] as ProjectRef[],
    visits: [] as [string, FoundPull][],
    url: "u",
    isPrivate: false,
    exists: true,
    open: true,
    author: "ann",
    countFails: null as Error | null,
  };
  const deps: ProjectDeps = {
    store: {
      list: async () => state.projects,
      add: async (_u, p) => void state.projects.push(p),
      remove: async (_u, p) => void (state.projects = state.projects.filter((x) => x.repo !== p.repo)),
      reviewed: async () => state.reviewed,
      visit: async (_u, role, pull) => (state.visits.push([role, pull]), "the-id"),
    },
    github: async () => ({
      getBoard: async (owner, repo) =>
        state.exists ? { owner, repo: repo.toLowerCase(), url: "u", isPrivate: state.isPrivate, totalPulls: 2, totalIssues: 3, pulls: [], issues: [] } : null,
      listIssues: async (_o, _r, after, filter) => (state.exists ? { isPrivate: state.isPrivate, total: 1, issues: [], next: `${after}-${filter}` } : null),
      countOpen: async (projects) => {
        if (state.countFails) throw state.countFails;
        return projects.slice(0, 1).map((p) => ({ ...p, openPulls: 2, openIssues: 3 }));
      },
      listOwnProjects: async () => [{ owner: "me", repo: "tool" }, { owner: "up", repo: "app" }],
      getPull: async (pr) => {
        if (pr.number === 404) throw new GitHubError("gone", 404);
        return { title: "T", url: state.url, author: state.author, updatedAt: "2026-12-21T00:00:00Z", open: state.open, headSha: "s", branch: "b", head: null, mergeable: true };
      },
    }),
  };
  return { deps, state };
}

test("a project is added once, under GitHub's own spelling", async () => {
  const { deps, state } = world();
  assert.deepEqual(await addProject(deps, me, { owner: "up", repo: "App" }), { owner: "up", repo: "app", openPulls: 2, openIssues: 3 });
  assert.deepEqual(state.projects, [{ owner: "up", repo: "app" }]);
  await removeProject(deps, me, { owner: "up", repo: "app" });
  assert.deepEqual(state.projects, []);
});

test("private, missing and badly named projects are refused, and there is a limit", async () => {
  const { deps, state } = world();
  state.isPrivate = true;
  await assert.rejects(addProject(deps, me, { owner: "up", repo: "app" }), code("not_found"));
  await assert.rejects(getBoard(deps, { owner: "up", repo: "app" }), code("not_found"));
  state.isPrivate = false;
  state.exists = false;
  await assert.rejects(addProject(deps, me, { owner: "up", repo: "app" }), code("not_found"));
  for (const [owner, repo] of [["-up", "app"], ["up", ".."], ["up", "a b"], ["u/p", "app"], ["", "app"]]) {
    await assert.rejects(addProject(deps, me, { owner, repo }), code("invalid_request"));
  }
  state.exists = true;
  state.projects = Array.from({ length: MAX_PROJECTS }, (_, i) => ({ owner: "up", repo: `r${i}` }));
  await assert.rejects(addProject(deps, me, { owner: "up", repo: "app" }), code("invalid_request"));
  await assert.rejects(getBoard(deps, { owner: "up", repo: "app" }, 'x" }'), code("invalid_request"));
});

test("the list has counts, and suggests projects the user reviews or owns but has not added", async () => {
  const { deps, state } = world();
  state.projects = [{ owner: "up", repo: "app" }, { owner: "old", repo: "gone" }];
  state.reviewed = [{ owner: "Up", repo: "App" }, { owner: "big", repo: "lib" }, { owner: "big", repo: "lib" }];
  const { items, suggestions } = await listProjects(deps, me);
  assert.deepEqual(items, [{ owner: "up", repo: "app", openPulls: 2, openIssues: 3 }, { owner: "old", repo: "gone" }]);
  assert.deepEqual(suggestions, [{ owner: "big", repo: "lib" }, { owner: "me", repo: "tool" }]);
  state.countFails = new GitHubError("busy", 502);
  assert.deepEqual((await listProjects(deps, me)).items[0], { owner: "up", repo: "app" });
  state.countFails = new GitHubError("bad token", 401);
  await assert.rejects(listProjects(deps, me), (e: unknown) => e instanceof GitHubError);
});

test("an open pull request of an added project can be opened, as its author or not", async () => {
  const { deps, state } = world();
  await assert.rejects(openPull(deps, me, { owner: "up", repo: "app" }, 5), code("not_found"), "the project was not added");
  state.projects = [{ owner: "up", repo: "app" }];
  assert.deepEqual(await openPull(deps, me, { owner: "UP", repo: "app" }, 5), { id: "the-id" });
  state.author = "Me";
  await openPull(deps, me, { owner: "up", repo: "app" }, 6);
  assert.deepEqual(state.visits.map(([role, p]) => [role, p.owner, p.number, p.author]), [["reviewer", "up", 5, "ann"], ["author", "up", 6, "Me"]]);
  state.url = "https://github.com/up/new-name/pull/7";
  await openPull(deps, me, { owner: "up", repo: "app" }, 7);
  assert.equal(state.visits[2][1].repo, "new-name", "stored as search finds it, so it is there once");
  await assert.rejects(openPull(deps, me, { owner: "up", repo: "app" }, 404), code("not_found"));
  state.open = false;
  await assert.rejects(openPull(deps, me, { owner: "up", repo: "app" }, 5), code("not_found"));
});

test("issues are only listed for public projects, with a known filter", async () => {
  const { deps, state } = world();
  const app = { owner: "up", repo: "app" };
  assert.deepEqual(await listIssues(deps, app, "c1", "free"), { total: 1, issues: [], next: "c1-free" });
  await assert.rejects(listIssues(deps, app, null, "mine"), code("invalid_request"));
  await assert.rejects(listIssues(deps, app, "a b", null), code("invalid_request"));
  state.isPrivate = true;
  await assert.rejects(listIssues(deps, app, null, null), code("not_found"));
});

test("routes", () => {
  const base = "https://x.test/functions/v1/projects";
  assert.deepEqual(projectRoute("GET", base), { name: "list" });
  assert.deepEqual(projectRoute("GET", `${base}/up/app?after=c1`), { name: "board", owner: "up", repo: "app", after: "c1" });
  assert.deepEqual(projectRoute("GET", `${base}/up/app/issues?filter=free`), { name: "issues", owner: "up", repo: "app", after: null, filter: "free" });
  assert.deepEqual(projectRoute("PUT", `${base}/up/app`), { name: "add", owner: "up", repo: "app" });
  assert.deepEqual(projectRoute("DELETE", `${base}/up/app`), { name: "remove", owner: "up", repo: "app" });
  assert.deepEqual(projectRoute("POST", `${base}/up/app/pulls/7`), { name: "open", owner: "up", repo: "app", number: 7 });
  assert.deepEqual(projectRoute("GET", `${base}/up/app/labels/7`), { name: "labels", owner: "up", repo: "app", number: 7 });
  assert.deepEqual(projectRoute("POST", `${base}/up/app/labels/7`), { name: "changeLabels", owner: "up", repo: "app", number: 7 });
  for (const [method, path] of [["PUT", "/up/app/labels/7"], ["POST", "/up/app"], ["GET", "/up"], ["POST", "/up/app/pulls/x"], ["POST", "/up/app/pulls/7/merge"], ["GET", "/up/app/pulls/7"]]) {
    assert.throws(() => projectRoute(method, base + path), code("not_found"));
  }
});
