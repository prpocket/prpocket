import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError, GitHubRest, type FoundPull, type PullComment } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import { getPr, listPrs, refresh, route, toApiError, MAX_FULL, PAGE_SIZE, type InboxDeps, type InboxStore, type PrRow } from "./inbox.ts";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const me = { id: "user-a", login: "me" };
const other = { id: "user-b", login: "other" };

function memoryStore() {
  const rows = new Map<string, PrRow & { userId: string }>();
  const syncs = new Map<string, { attempted: number; syncedAt?: string }>();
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
    finishSync: async (u, at) => void (syncs.get(u)!.syncedAt = at),
    getSyncedAt: async (u) => syncs.get(u)?.syncedAt ?? null,
    listRows: async (u) => mine(u).map((r) => ({ ...r })),
    pageRows: async (u, after, limit) =>
      mine(u)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || a.id.localeCompare(b.id))
        .filter((r) => !after || Date.parse(r.updatedAt) < Date.parse(after.updatedAt) ||
          (Date.parse(r.updatedAt) === Date.parse(after.updatedAt) && r.id > after.id))
        .slice(0, limit),
    getRow: async (u, id) => own(u, id) && { ...own(u, id)! },
    savePulls: async (u, pulls) => {
      for (const p of pulls) {
        const old = mine(u).find((r) => r.owner === p.owner && r.repo === p.repo && r.number === p.number);
        if (old) Object.assign(old, p);
        else {
          const id = uuid(++ids);
          rows.set(id, { ...p, id, userId: u, facts: null, factsUpdatedAt: null, checkedAt: null });
        }
      }
    },
    saveFacts: async (u, id, update) => {
      const row = own(u, id);
      if (row) Object.assign(row, Object.fromEntries(Object.entries(update).filter(([, v]) => v !== undefined)));
    },
    deleteRows: async (u, list) => void list.forEach((id) => own(u, id) && rows.delete(id)),
  };
  return { store, rows };
}

const T0 = Date.parse("2026-12-22T12:00:00Z");
const found = (n: number, updatedAt = "2026-12-21T00:00:00Z"): FoundPull =>
  ({ owner: "up", repo: "app", number: n, title: `PR ${n}`, url: `https://github.com/up/app/pull/${n}`, updatedAt });

function world(pulls: FoundPull[] = [found(1)]) {
  const state = {
    now: T0,
    pulls,
    complete: true,
    open: true,
    mergeable: true as boolean | null,
    checks: ["passed"] as ("passed" | "failed" | "running")[],
    comments: [] as PullComment[],
    fail: null as null | ((n: number) => Error | null),
    calls: [] as string[],
    built: 0,
  };
  const { store, rows } = memoryStore();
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
        getPull: async (pr) => {
          note("pull", pr.number);
          const p = state.pulls.find((x) => x.number === pr.number) ?? found(pr.number);
          return {
            title: p.title, url: p.url, updatedAt: p.updatedAt, open: state.open, headSha: "sha1", branch: "fix", baseBranch: "dev",
            head: { owner: "me", repo: "app", branch: "fix" }, mergeable: state.mergeable,
          };
        },
        listIssueComments: async (pr) => (note("issue", pr.number), state.comments),
        behindBy: async () => 3,
        branchCommits: async () => null,
        contains: async () => false,
        listReviewComments: async () => [],
        listReviews: async (pr) =>
          (note("reviews", pr.number), [{ id: "r1", author: "boss", isBot: false, body: "", url: "u", at: "2026-12-01T00:00:00Z", reviewState: "APPROVED" }]),
        listCommits: async () => [],
        listChecks: async () => (note("checks"), state.checks.map((s) => ({ name: "ci", state: s, url: "u" }))),
        getFile: async () => null,
        getWorkflowState: async () => null,
        listSecretNames: async () => null,
      };
    },
  };
  return { deps, state, rows };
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
  assert.deepEqual(await again(), ["pull:1", "checks"]);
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
  assert.equal(await limited.deps.store.getSyncedAt(me.id), null);
  assert.ok(limited.state.calls.length <= 5, "no new work after the limit");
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

test("routes and GitHub errors follow the API", () => {
  const base = "https://x.test";
  assert.deepEqual(route("GET", `${base}/prs?cursor=abc`), { name: "list", cursor: "abc", role: "author" });
  assert.deepEqual(route("GET", `${base}/functions/v1/prs`), { name: "list", cursor: null, role: "author" });
  assert.deepEqual(route("GET", `${base}/prs?role=reviewer`), { name: "list", cursor: null, role: "reviewer" });
  assert.deepEqual(route("GET", `${base}/prs/abc/files`), { name: "files", id: "abc" });
  assert.deepEqual(route("POST", `${base}/prs/abc/review`), { name: "review", id: "abc" });
  assert.deepEqual(route("GET", `${base}/prs/abc/checkup`), { name: "checkup", id: "abc" });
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
