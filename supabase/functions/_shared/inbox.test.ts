import { test } from "node:test";
import assert from "node:assert/strict";
import { type FailedCheck, GitHubError, GitHubRest, type FoundPull, type PullComment } from "../../../packages/github/src/index.ts";
import { fixWorkflow } from "../../../packages/agents/src/workflow.ts";
import { ApiError } from "./errors.ts";
import type { KeptSetup } from "./setups.ts";
import { getPr, KEEP_VISITED_MS, listPrs, refresh, route, toApiError, MAX_FULL, PAGE_SIZE, type InboxDeps, type InboxStore, type PrRow } from "./inbox.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const me = { id: "user-a", login: "me" };
const other = { id: "user-b", login: "other" };

function memoryStore() {
  const rows = new Map<string, PrRow & { userId: string }>();
  const syncs = new Map<string, { attempted: number; author?: string; reviewer?: string }>();
  let ids = 0;
  const mine = (u: string) => [...rows.values()].filter((r) => r.userId === u);
  const own = (u: string, id: string) => (rows.get(id)?.userId === u ? rows.get(id)! : null);
  const store: InboxStore = {
    claimSync: async (u, now, gap) => {
      const s = syncs.get(u);
      if (s && now - s.attempted < gap) return { ok: false, retryAfter: Math.ceil((s.attempted + gap - now) / 1000) };
      syncs.set(u, { ...s, attempted: now });
      return { ok: true };
    },
    finishSync: async (u, at, roles) => roles.forEach((role) => (syncs.get(u)![role] = at)),
    getSyncedAt: async (u, role) => syncs.get(u)?.[role] ?? null,
    listRows: async (u) => mine(u).map((r) => ({ ...r })),
    pageRows: async (u, role, after, limit) =>
      mine(u)
        .filter((r) => r.role === role && !r.visitedAt)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id))
        .filter((r) => !after || Date.parse(r.updatedAt) < Date.parse(after.updatedAt) ||
          (Date.parse(r.updatedAt) === Date.parse(after.updatedAt) && r.id > after.id))
        .slice(0, limit),
    getRow: async (u, id) => own(u, id) && { ...own(u, id)! },
    savePulls: async (u, role, pulls) => {
      for (const { reviewRequested: _, author = null, ...found } of pulls) {
        const p = { ...found, role, author, visitedAt: null };
        const old = mine(u).find((r) => r.owner === p.owner && r.repo === p.repo && r.number === p.number);
        if (old) Object.assign(old, p);
        else {
          const id = uuid(++ids);
          rows.set(id, { ...p, id, userId: u, facts: null, factsUpdatedAt: null, checkedAt: null, muted: false, unmutedAt: null });
        }
      }
    },
    saveFacts: async (u, id, update) => {
      const row = own(u, id);
      if (row) Object.assign(row, Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined)));
    },
    touch: async (u, list, checkedAt) => void list.forEach((id) => own(u, id) && (own(u, id)!.checkedAt = checkedAt)),
    deleteRows: async (u, list) => void list.forEach((id) => own(u, id) && rows.delete(id)),
  };
  return { store, rows, syncs };
}

const T0 = Date.parse("2026-12-22T12:00:00Z");
const found = (n: number, updatedAt = "2026-12-21T00:00:00Z"): FoundPull =>
  ({ owner: "up", repo: "app", number: n, title: `PR ${n}`, url: `https://github.com/up/app/pull/${n}`, updatedAt });

function world(pulls: FoundPull[] = [found(1)]) {
  const state = {
    now: T0,
    pulls,
    complete: true,
    toReview: [] as FoundPull[],
    reviewComplete: true,
    reviewSearchFails: null as Error | null,
    requested: [] as string[],
    requestedTeams: [] as string[],
    headSha: "sha1",
    myReview: null as string | null,
    fork: null as null | { owner: string; repo: string },
    open: true,
    mergeable: true as boolean | null,
    checks: ["passed"] as ("passed" | "failed" | "running")[],
    failures: [] as FailedCheck[] | null,
    comments: [] as PullComment[],
    fail: null as null | ((n: number) => Error | null),
    calls: [] as string[],
    built: 0,
    compareFails: null as Error | null,
    glanceFails: null as Error | null,
  };
  const { store, rows, syncs } = memoryStore();
  const note = (name: string, n?: number) => {
    state.calls.push(n === undefined ? name : `${name}:${n}`);
    const error = n === undefined ? null : state.fail?.(n);
    if (error) throw error;
  };
  const deps: InboxDeps = {
    store,
    now: () => state.now,
    github: async () => {
      state.built++;
      return {
        searchOpenPulls: async () => (note("search"), { pulls: state.pulls, complete: state.complete }),
        searchReviewPulls: async () => {
          if (state.reviewSearchFails) throw state.reviewSearchFails;
          return { pulls: state.toReview, complete: state.reviewComplete };
        },
        glance: async (prs) => {
          note("glance");
          if (state.glanceFails) throw state.glanceFails;
          return prs.map(() => (state.open ? { headSha: state.headSha, conflict: state.mergeable === null ? null : !state.mergeable, checks: state.checks.join() } : null));
        },
        findFork: async () => state.fork,
        listFiles: async () => ({ files: [], truncated: false }),
        createReview: async () => "u",
        getPull: async (pr) => {
          note("pull", pr.number);
          const p = [...state.pulls, ...state.toReview].find((x) => x.number === pr.number) ?? found(pr.number);
          return {
            title: p.title, url: p.url, updatedAt: p.updatedAt, open: state.open, headSha: state.headSha, branch: "fix", baseBranch: "dev",
            head: { owner: "me", repo: "app", branch: "fix" }, mergeable: state.mergeable,
            requestedReviewers: [...state.requested, ...state.requestedTeams], requestedTeams: state.requestedTeams,
          };
        },
        listIssueComments: async (pr) => (note("issue", pr.number), state.comments),
        behindBy: async () => {
          if (state.compareFails) throw state.compareFails;
          return 3;
        },
        branchCommits: async () => null,
        contains: async () => false,
        listReviewComments: async () => [],
        listReviews: async (pr) =>
          (note("reviews", pr.number), [
            { id: "r1", author: "boss", isBot: false, body: "", url: "u", at: "2026-12-01T00:00:00Z", reviewState: "APPROVED" },
            ...(state.myReview
              ? [{ id: "r2", author: "me", isBot: false, body: "", url: "u", at: "2026-12-02T00:00:00Z", reviewState: "COMMENTED", commitId: state.myReview }]
              : []),
          ]),
        listCommits: async () => [],
        listChecks: async () => (note("checks"), state.checks.map((s) => ({ name: "ci", state: s, url: "u" }))),
        lookIntoFailures: async () => (note("failures"), state.failures),
        getFile: async () => null,
        getWorkflowState: async () => null,
        listSecretNames: async () => null,
      };
    },
  };
  return { deps, state, rows, syncs };
}

const code = (c: string) => (e: unknown) => e instanceof ApiError && e.code === c;

test("the first list syncs, and later lists come from the store", async () => {
  const { deps, state } = world();
  const first = await listPrs(deps, me, null);
  assert.equal(first.items.length, 1);
  assert.deepEqual(first.items[0].badges, ["approved"]);
  assert.equal(first.syncedAt, new Date(T0).toISOString());
  assert.equal("activeRun" in first.items[0], false);
  state.calls.length = 0;
  await listPrs(deps, me, null);
  assert.deepEqual(state.calls, []);
});

test("a change that its team still works on is not called ready", async () => {
  const { deps } = world();
  const { id } = (await listPrs(deps, me, null)).items[0];
  const run = { id: "r", prId: id, state: "staged", stagedSha: "s", note: "SUMMARY: Done", mode: "change", instruction: "Fix it", teamId: "t", handle: null, createdAt: new Date(T0).toISOString() };
  const shown = async (more: object) => {
    const runs = { activeFor: async () => [{ ...run, ...more }], latestFor: async () => null } as never;
    return (await listPrs({ ...deps, runs }, me, null)).items[0].activeRun;
  };
  const busy = await shown({ teamWorks: true });
  assert.deepEqual([busy?.state, busy?.stagedSha, busy?.report], ["running", undefined, undefined]);
  assert.deepEqual([(await shown({}))?.state, (await shown({}))?.stagedSha], ["staged", "s"]);
});

test("refresh is allowed once a minute", async () => {
  const { deps, state } = world();
  await refresh(deps, me);
  state.now += 20_000;
  await assert.rejects(() => refresh(deps, me), (e: unknown) => code("rate_limited")(e) && (e as ApiError).retryAfter === 40);
  state.now += 40_000;
  await refresh(deps, me);
  // Another user has their own minute.
  await refresh(deps, other);
});

test("only changed or unsettled PRs are read again", async () => {
  const { deps, state } = world([found(1), found(2)]);
  await refresh(deps, me);
  const again = async () => {
    state.now += 61_000;
    state.calls.length = 0;
    await refresh(deps, me);
    return state.calls.filter((c) => c !== "search");
  };
  assert.deepEqual(await again(), []);

  state.pulls = [found(1, "2026-12-22T00:00:00Z"), found(2)];
  state.checks = ["failed"];
  const calls = await again();
  assert.ok(calls.includes("issue:1") && !calls.includes("issue:2"));

  // PR 1 is failing: its checks are read again, its comments are not.
  state.checks = ["passed"];
  assert.deepEqual(await again(), ["glance", "pull:1", "checks"]);
  assert.deepEqual(await again(), []);

  // Conflicts appear without the PR changing, so quiet PRs are looked at now and then.
  state.now += 31 * 60_000;
  state.mergeable = false;
  await again();
  const list = await listPrs(deps, me, null);
  assert.ok(list.items.every((i) => i.badges.includes("conflict")));

  // Unknown mergeability keeps the last answer and is asked again.
  state.mergeable = null;
  state.now += 31 * 60_000;
  await again();
  assert.ok((await listPrs(deps, me, null)).items[0].badges.includes("conflict"));
  assert.ok((await again()).includes("pull:1"));
});

test("says why checks failed when it was not the code, and looks only once", async () => {
  const { deps, state, rows } = world();
  await refresh(deps, me);
  const [id] = [...rows.keys()];
  const says = async (checks: typeof state.checks, failures: FailedCheck[] | null, sha: string) => {
    Object.assign(state, { checks, failures, headSha: sha });
    return (await getPr(deps, me, id)).failure;
  };
  assert.equal(await says(["passed"], [{ outside: "x" }], "s1"), undefined);
  assert.equal(await says(["failed", "running"], [{ outside: "x" }], "s1"), undefined);
  assert.ok(!state.calls.includes("failures"));
  assert.deepEqual(await says(["failed"], [{ outside: "a download was refused" }], "s1"), { outside: "a download was refused" });
  assert.deepEqual(await says(["failed"], [], "s1"), { outside: "a download was refused" });
  assert.equal(state.calls.filter((c) => c === "failures").length, 1);
  // One that could be the code decides.
  assert.equal(await says(["failed", "failed"], [{ outside: "x" }, {}], "s2"), undefined);
  assert.equal(await says(["failed", "failed"], [{ outside: "x" }], "s3"), undefined);
  assert.equal(await says(["failed"], null, "s4"), undefined);
  assert.deepEqual(await says(["failed"], [{ hidden: true, step: "Build" }], "s5"), { hidden: true, step: "Build" });
  assert.deepEqual(await says(["failed", "failed"], [{ hidden: true, step: "Build" }, { outside: "x" }], "s6"), { hidden: true });
});

test("closed PRs are removed, but not when the search was cut off", async () => {
  const { deps, state, rows } = world([found(1), found(2)]);
  await refresh(deps, me);
  state.pulls = [found(1)];
  state.complete = false;
  state.now += 61_000;
  await refresh(deps, me);
  assert.equal(rows.size, 2);
  state.complete = true;
  state.now += 61_000;
  await refresh(deps, me);
  assert.deepEqual([...rows.values()].map((r) => r.number), [1]);
});

test("a refresh reads a bounded number of PRs and catches up later", async () => {
  const { deps, state, rows } = world(Array.from({ length: MAX_FULL + 5 }, (_, i) => found(i + 1)));
  await refresh(deps, me);
  assert.equal([...rows.values()].filter((r) => r.facts).length, MAX_FULL);
  state.now += 61_000;
  await refresh(deps, me);
  assert.equal([...rows.values()].filter((r) => r.facts).length, MAX_FULL + 5);
});

test("one unreadable PR is skipped, but a rate limit stops the refresh", async () => {
  const skip = world([found(1), found(2)]);
  skip.state.fail = (n) => (n === 1 ? new GitHubError("no", 403) : null);
  await refresh(skip.deps, me);
  assert.deepEqual([...skip.rows.values()].map((r) => !!r.facts), [false, true]);

  const limited = world(Array.from({ length: 10 }, (_, i) => found(i + 1)));
  limited.state.fail = () => new GitHubError("slow down", 403, { retryAfter: 90 });
  await assert.rejects(() => refresh(limited.deps, me), (e: unknown) => e instanceof GitHubError && e.rateLimited);
  assert.equal(await limited.deps.store.getSyncedAt(me.id, "author"), null);
  const started = new Set(limited.state.calls.filter((c) => c.includes(":")).map((c) => c.split(":")[1]));
  assert.equal(started.size, 4, "no new work after the limit");
});

test("pages follow each other without gaps or repeats", async () => {
  const { deps } = world(Array.from({ length: PAGE_SIZE + 3 }, (_, i) => found(i + 1)));
  const first = await listPrs(deps, me, null);
  assert.equal(first.items.length, PAGE_SIZE);
  const second = await listPrs(deps, me, first.nextCursor!);
  assert.equal(second.items.length, 3);
  assert.equal(second.nextCursor, undefined);
  assert.equal(new Set([...first.items, ...second.items].map((i) => i.id)).size, PAGE_SIZE + 3);
  await assert.rejects(() => listPrs(deps, me, "junk!"), code("invalid_request"));
  await assert.rejects(() => listPrs(deps, me, btoa(`2026-12-01T00:00:00Z),user_id.neq.x|${uuid(1)}`)), code("invalid_request"));
});

test("the detail has threads, checks, the head and the fork's setup", async () => {
  const { deps, state } = world();
  await refresh(deps, me);
  const [item] = (await listPrs(deps, me, null)).items;
  state.comments = [{ id: "c9", author: "boss", isBot: false, body: "please fix", url: "u", at: "2026-12-20T00:00:00Z" }];
  const detail = await getPr(deps, me, item.id);
  assert.equal(detail.headSha, "sha1");
  assert.deepEqual(detail.head, { owner: "me", repo: "app", branch: "fix" });
  assert.deepEqual(detail.threads, state.comments);
  assert.deepEqual(detail.checks, [{ name: "ci", state: "passed", url: "u" }]);
  assert.equal(detail.setup.ready, false);
  assert.equal(detail.behindBy, 3);
  assert.deepEqual(detail.badges, ["needs_reply", "approved"]);
  assert.deepEqual((await listPrs(deps, me, null)).items[0].badges, ["needs_reply", "approved"]);
  state.compareFails = new GitHubError("took too long", 500);
  assert.equal((await getPr(deps, me, item.id)).behindBy, 0, "the page doesn't need it");
});

test("another user's PR, a bad id and a closed PR are all not found", async () => {
  const { deps, state, rows } = world();
  await refresh(deps, me);
  const [item] = (await listPrs(deps, me, null)).items;
  state.built = 0;
  await assert.rejects(() => getPr(deps, other, item.id), code("not_found"));
  await assert.rejects(() => getPr(deps, me, "1; drop table"), code("not_found"));
  assert.equal(state.built, 0, "no token is fetched for a PR that isn't yours");
  assert.equal((await listPrs(deps, other, null)).items[0].id === item.id, false);
  state.open = false;
  await assert.rejects(() => getPr(deps, me, item.id), code("not_found"));
  assert.equal(rows.has(item.id), false);
});

test("a PR whose repository is gone is not found, although its comments fail too", async () => {
  const { deps, state, rows } = world();
  await refresh(deps, me);
  const [item] = (await listPrs(deps, me, null)).items;
  state.fail = () => new GitHubError("gone", 404);
  await assert.rejects(() => getPr(deps, me, item.id), code("not_found"));
  assert.equal(rows.size, 0);
});

test("comments and checks are asked for without waiting for the PR, and the checks again when it moved", async () => {
  const { deps, state } = world();
  await refresh(deps, me);
  const [item] = (await listPrs(deps, me, null)).items;
  const build = deps.github;
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  deps.github = async () => {
    const github = await build();
    return { ...github, getPull: async (pr) => (await held, github.getPull(pr)) };
  };
  state.calls.length = 0;
  const reading = getPr(deps, me, item.id);
  await new Promise((done) => setTimeout(done));
  assert.deepEqual(state.calls.sort(), ["checks", "issue:1", "reviews:1"]);
  release();
  assert.equal((await reading).headSha, "sha1");
  assert.equal(state.calls.filter((c) => c === "checks").length, 1, "what was guessed right is not asked twice");

  // Someone pushed since: nothing of the old commit may be shown.
  deps.github = async () => ({ ...(await build()), listChecks: async (_o, _r, sha) => [{ name: `ci of ${sha}`, state: "passed", url: "u" }] });
  state.headSha = "sha2";
  assert.deepEqual((await getPr(deps, me, item.id)).checks.map((c) => c.name), ["ci of sha2"]);
});

test("checks that look the same from afar are not read again, for a while", async () => {
  const { deps, state, rows } = world([found(1), found(2)]);
  state.checks = ["failed"];
  await refresh(deps, me);
  const again = async (later = 61_000) => {
    state.now += later;
    state.calls.length = 0;
    await refresh(deps, me);
    return state.calls.filter((c) => c !== "search").sort();
  };
  const all = ["checks", "checks", "glance", "pull:1", "pull:2"];
  assert.deepEqual(await again(), all, "the first time there is nothing to compare with");
  assert.deepEqual(await again(), ["glance"]);
  assert.ok([...rows.values()].every((r) => r.checkedAt === new Date(state.now).toISOString()), "it still counts as looked at");
  // Each of these is news.
  state.checks = ["running"];
  assert.deepEqual(await again(), all);
  state.headSha = "sha2";
  assert.deepEqual(await again(), all);
  state.mergeable = false;
  assert.deepEqual(await again(), all);
  assert.deepEqual(await again(), ["glance"]);
  assert.ok((await listPrs(deps, me, null)).items.every((i) => i.badges.includes("conflict")));
  assert.deepEqual(await again(3 * 3_600_000), all, "a look isn't trusted for ever");
  // Without the look everything is read, as before. A limit still stops it.
  state.glanceFails = new GitHubError("odd", 0);
  assert.deepEqual(await again(), all);
  state.glanceFails = new GitHubError("slow down", 0, { retryAfter: 60 });
  await assert.rejects(again(), (e: unknown) => e instanceof GitHubError && e.rateLimited);
});

test("a fork that is ready for Claude is not looked at again on every page", async () => {
  const { deps } = world();
  let looks = 0;
  const build = deps.github;
  deps.github = async () => ({
    ...(await build()),
    getFile: async (_o, _r, path) => (path.endsWith(".yml") ? (looks++, fixWorkflow({ check: "npm test" } as never)) : null),
    getWorkflowState: async () => "active",
    listSecretNames: async () => ["CLAUDE_CODE_OAUTH_TOKEN"],
  });
  const kept = new Map<string, { found: KeptSetup; checkedAt: string }>();
  deps.setups = { get: async (u, p) => kept.get(u + p) ?? null, save: async (u, p, found, checkedAt) => void kept.set(u + p, { found, checkedAt }), forget: async () => kept.clear() };
  await refresh(deps, me);
  const [item] = (await listPrs(deps, me, null)).items;
  const first = await getPr(deps, me, item.id);
  assert.equal(first.setup.ready, true);
  assert.deepEqual((await getPr(deps, me, item.id)).setup, first.setup);
  assert.equal(looks, 1);
});

const theirs = (n: number, extra: Partial<FoundPull> = {}): FoundPull => ({ ...found(n), author: "ann", ...extra });
const numbers = async (deps: InboxDeps, role: "author" | "reviewer") => (await listPrs(deps, me, null, role)).items.map((i) => i.number).sort();

test("each role has its own list, and the user's own PR is never one to review", async () => {
  const { deps, state } = world([found(1)]);
  state.toReview = [theirs(1), theirs(2, { reviewRequested: true })];
  state.requested = ["Me"];
  await refresh(deps, me);
  assert.deepEqual(await numbers(deps, "author"), [1]);
  const [item] = (await listPrs(deps, me, null, "reviewer")).items;
  assert.deepEqual([item.number, item.role, item.author], [2, "reviewer", "ann"]);
  assert.deepEqual(item.badges, ["review_requested", "approved"]);
  const [own] = (await listPrs(deps, me, null)).items;
  assert.deepEqual([own.role, "author" in own], ["author", false]);
});

test("one role's list never removes the other role's PRs", async () => {
  const { deps, state, rows } = world([found(1), found(2)]);
  state.toReview = [theirs(3), theirs(4)];
  await refresh(deps, me);
  const after = async (change: Partial<typeof state>) => {
    Object.assign(state, change);
    state.now += 61_000;
    await refresh(deps, me);
    return [...rows.values()].map((r) => r.number).sort();
  };
  assert.deepEqual(await after({ pulls: [], toReview: [], complete: false, reviewComplete: false }), [1, 2, 3, 4]);
  assert.deepEqual(await after({ complete: true }), [3, 4]);
  assert.deepEqual(await after({ pulls: [found(1)], complete: false, reviewComplete: true }), [1]);
});

test("a closed PR that a cut-off list leaves out goes once it is read", async () => {
  const { deps, state, rows } = world([]);
  state.toReview = [theirs(3)];
  await refresh(deps, me);
  Object.assign(state, { toReview: [], reviewComplete: false, open: false, now: state.now + 31 * 60_000 });
  await refresh(deps, me);
  assert.equal(rows.size, 0);
});

test("a PR found for the other role moves there, keeps its id and is read again", async () => {
  const { deps, state, rows } = world([]);
  state.toReview = [theirs(5)];
  await refresh(deps, me);
  const [before] = [...rows.values()];
  Object.assign(state, { pulls: [found(5)], toReview: [], now: state.now + 61_000 });
  await refresh(deps, me);
  const [after] = [...rows.values()];
  assert.deepEqual([rows.size, after.id, after.role], [1, before.id, "author"]);
  assert.equal(after.facts?.botReview, false);
});

test("both roles are read in every refresh, however long one list is", async () => {
  const many = (from: number, count: number) => Array.from({ length: count }, (_, i) => found(from + i));
  const read = async (own: number, others: number) => {
    const { deps, state, rows } = world(many(1, own));
    state.toReview = many(1000, others).map((p) => ({ ...p, author: "ann" }));
    await refresh(deps, me);
    const done = [...rows.values()].filter((r) => r.facts);
    return [done.filter((r) => r.role === "author").length, done.filter((r) => r.role === "reviewer").length];
  };
  assert.deepEqual(await read(50, 50), [MAX_FULL / 2, MAX_FULL / 2]);
  assert.deepEqual(await read(50, 3), [MAX_FULL - 3, 3]);
  assert.deepEqual(await read(3, 50), [3, MAX_FULL - 3]);
});

test("the first visit to a role reads it when an earlier version only read the other", async () => {
  const { deps, state, syncs } = world();
  state.toReview = [theirs(2)];
  syncs.set(me.id, { attempted: 0, author: new Date(T0 - 3_600_000).toISOString() });
  assert.deepEqual(await numbers(deps, "reviewer"), [2]);
  state.calls.length = 0;
  await numbers(deps, "reviewer");
  assert.deepEqual(state.calls, []);
});

test("when PRs to review can't be found, the user's own still load and nothing looks empty", async () => {
  const { deps, state } = world();
  state.reviewSearchFails = new GitHubError("down", 503);
  assert.deepEqual(await numbers(deps, "author"), [1]);
  await assert.rejects(() => listPrs(deps, me, null, "reviewer"), code("rate_limited"));
  state.now += 61_000;
  await assert.rejects(() => listPrs(deps, me, null, "reviewer"), code("github_error"));
  state.reviewSearchFails = new GitHubError("slow down", 403, { retryAfter: 30 });
  state.now += 61_000;
  await assert.rejects(() => refresh(deps, me), (e: unknown) => e instanceof GitHubError && e.rateLimited);
});

test("a request to the user's team counts, also when the detail was opened first", async () => {
  const { deps, state } = world([]);
  state.toReview = [theirs(2)];
  await refresh(deps, me);
  const [item] = (await listPrs(deps, me, null, "reviewer")).items;
  Object.assign(state, { requestedTeams: ["core"], toReview: [theirs(2, { updatedAt: "2026-12-22T00:00:00Z", reviewRequested: true })] });
  await getPr(deps, me, item.id);
  state.now += 61_000;
  await refresh(deps, me);
  assert.ok((await getPr(deps, me, item.id)).badges.includes("review_requested"));
  state.requestedTeams = [];
  assert.ok(!(await getPr(deps, me, item.id)).badges.includes("review_requested"));
});

test("the detail of someone else's PR has no setup without a fork, and names no author among the reviewers", async () => {
  const { deps, state } = world([]);
  state.toReview = [theirs(2, { author: "boss" })];
  state.comments = [{ id: "c9", author: "ann", isBot: false, body: "please look", url: "u", at: "2026-12-20T00:00:00Z" }];
  state.myReview = "sha0";
  const github = await deps.github();
  deps.github = async () => ({ ...github, getWorkflowState: async () => assert.fail("setup is not checked") });
  await refresh(deps, me);
  const [item] = (await listPrs(deps, me, null, "reviewer")).items;
  const detail = await getPr(deps, me, item.id);
  assert.deepEqual(detail.setup, { ready: false, checks: [] });
  assert.deepEqual(detail.badges, ["new_commits"], "no needs_reply, and the author's own approval doesn't count");
  assert.deepEqual(detail.reviewers.map((r) => [r.login, r.state]), [["me", "commented"]]);
  assert.deepEqual([detail.role, detail.author, detail.threads.length], ["reviewer", "boss", 1]);
});

test("a PR opened from a project is on no list, survives a refresh, and joins a list once GitHub says so", async () => {
  const { deps, state, rows } = world([]);
  await refresh(deps, me);
  const visited = { ...theirs(5), id: uuid(500), userId: me.id, role: "reviewer" as const, author: "ann", facts: null, factsUpdatedAt: null, checkedAt: null, visitedAt: new Date(state.now).toISOString(), muted: false, unmutedAt: null };
  rows.set(visited.id, visited);
  state.now += 60_000;
  state.calls = [];
  await refresh(deps, me);
  assert.deepEqual((await listPrs(deps, me, null, "reviewer")).items, []);
  assert.ok(!state.calls.includes("pull:5"), "it is read when it is opened, not in the background");
  const opened = await getPr(deps, me, visited.id);
  assert.deepEqual([opened.number, opened.muted], [5, undefined]);

  state.toReview = [theirs(5, { author: "ann" })];
  state.now += 60_000;
  await refresh(deps, me);
  assert.deepEqual((await listPrs(deps, me, null, "reviewer")).items.map((i) => [i.id, i.muted]), [[visited.id, false]]);

  rows.get(visited.id)!.visitedAt = new Date(state.now).toISOString();
  state.toReview = [];
  state.now += KEEP_VISITED_MS + 1;
  await refresh(deps, me);
  assert.equal(rows.has(visited.id), false, "forgotten after a month");
});

test("routes and GitHub errors follow the API", () => {
  const base = "https://x.test";
  assert.deepEqual(route("GET", `${base}/prs?cursor=abc`), { name: "list", cursor: "abc", role: "author" });
  assert.deepEqual(route("GET", `${base}/functions/v1/prs`), { name: "list", cursor: null, role: "author" });
  assert.deepEqual(route("GET", `${base}/prs?role=reviewer`), { name: "list", cursor: null, role: "reviewer" });
  assert.deepEqual(route("GET", `${base}/prs/abc/files`), { name: "files", id: "abc" });
  assert.deepEqual(route("POST", `${base}/prs/abc/review`), { name: "review", id: "abc" });
  assert.deepEqual(route("GET", `${base}/prs/abc/checkup`), { name: "checkup", id: "abc" });
  assert.deepEqual(route("PUT", `${base}/prs/abc/mute`), { name: "mute", id: "abc" });
  assert.deepEqual(route("POST", `${base}/prs/abc/rerun`), { name: "rerun", id: "abc" });
  assert.deepEqual(route("POST", `${base}/prs/refresh`), { name: "refresh" });
  assert.deepEqual(route("GET", `${base}/prs/abc`), { name: "detail", id: "abc" });
  assert.deepEqual(route("POST", `${base}/prs/abc/runs`), { name: "startRun", id: "abc" });
  assert.throws(() => route("GET", `${base}/prs/abc/runs`), code("not_found"));
  assert.throws(() => route("DELETE", `${base}/prs`), code("not_found"));
  const limited = toApiError(new GitHubError("GET /x", 429, { retryAfter: 7 })) as ApiError;
  assert.deepEqual([limited.status, limited.retryAfter], [429, 7]);
  const broken = toApiError(new GitHubError("GET /secret/path failed", 500)) as ApiError;
  assert.equal(broken.status, 502);
  assert.ok(!broken.message.includes("secret"));
});

test("with the real client, the token stays out of every answer and error", async () => {
  const { deps } = world();
  const hosts = new Set<string>();
  let status = 200;
  const fetcher = (async (url: string) => {
    hosts.add(new URL(url).host);
    const json = url.includes("/search/")
      ? { total_count: 0, items: [] }
      : { message: "Bad credentials" };
    return new Response(JSON.stringify(json), { status });
  }) as unknown as typeof fetch;
  deps.github = async () => new GitHubRest({ token: "secret-token", fetch: fetcher });
  const answer = await listPrs(deps, me, null);
  assert.ok(!JSON.stringify(answer).includes("secret-token"));
  status = 401;
  await assert.rejects(
    () => refresh(deps, other),
    (e: unknown) => e instanceof GitHubError && e.status === 401 && !e.message.includes("secret-token"),
  );
  assert.deepEqual([...hosts], ["api.github.com"]);
});
