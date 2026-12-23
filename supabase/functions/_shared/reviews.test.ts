import { test } from "node:test";
import assert from "node:assert/strict";
import { GitHubError } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import type { InboxDeps, PrRow } from "./inbox.ts";
import { getFiles, MAX_REVIEW, ownPrOnly, submitReview } from "./reviews.ts";
import { MAX_COMMENTS, MAX_LINE_COMMENT } from "./line-comments.ts";
import { getDiff, startRun, type RunDeps } from "./runs.ts";
import { openSetupPull } from "./setup-pull.ts";
import { updateBranch } from "./update-branch.ts";

const PR = "11111111-1111-4111-8111-111111111111";
const RUN = "22222222-2222-4222-8222-222222222222";
const me = { id: "u", login: "me" };
const code = (c: string, text?: RegExp) => (e: unknown) => e instanceof ApiError && e.code === c && (!text || text.test(e.message));
const file = (path: string, patch?: string) => ({ path, status: "modified", sha: "f", additions: 1, deletions: 0, ...(patch === undefined ? {} : { patch }) });

function world(over: { role?: PrRow["role"]; heads?: string[]; files?: ReturnType<typeof file>[]; truncated?: boolean; open?: boolean; refuse?: Error } = {}) {
  const row = { id: PR, owner: "up", repo: "app", number: 7, role: over.role ?? "reviewer", author: "ann" } as PrRow;
  const heads = over.heads ?? ["sha1"];
  const posted: unknown[] = [];
  const deleted: string[] = [];
  let built = 0;
  const github = {
    getPull: async () => ({ open: over.open ?? true, url: "https://github.com/up/app/pull/7", headSha: heads.length > 1 ? heads.shift() : heads[0] }),
    listFiles: async () => ({ files: over.files ?? [file("a.ts", "@@")], truncated: over.truncated ?? false }),
    createReview: async (_: unknown, review: unknown) => {
      posted.push(review);
      if (over.refuse) throw over.refuse;
      return "https://github.com/up/app/pull/7#r1";
    },
  };
  const deps = {
    store: { getRow: async (u: string, id: string) => (u === "u" && id === PR ? row : null), deleteRows: async (_: string, ids: string[]) => void deleted.push(...ids) },
    github: async () => (built++, github),
    now: () => 0,
  } as unknown as InboxDeps;
  return { deps, posted, deleted, built: () => built };
}

test("the files come with the commit they belong to", async () => {
  assert.deepEqual(await getFiles(world().deps, me, PR), {
    headSha: "sha1", files: [{ path: "a.ts", additions: 1, deletions: 0, patch: "@@" }], truncated: false, url: "https://github.com/up/app/pull/7/files", lineComments: MAX_COMMENTS,
  });
  // A push while reading: read again, and give up when it keeps moving.
  assert.equal((await getFiles(world({ heads: ["a", "b", "b"] }).deps, me, PR)).headSha, "b");
  await assert.rejects(getFiles(world({ heads: ["a", "b", "c"] }).deps, me, PR), code("branch_moved"));
});

test("a renamed file says what it was called", async () => {
  const moved = { ...file("scripts/run.sh", "@@"), status: "renamed", from: "docs/example.sh" };
  const { files } = await getFiles(world({ files: [moved] }).deps, me, PR);
  assert.deepEqual(files, [{ path: "scripts/run.sh", additions: 1, deletions: 0, note: "Renamed from docs/example.sh.", patch: "@@" }]);
});

test("anything left out of the files is said", async () => {
  const get = (over: Parameters<typeof world>[0]) => getFiles(world(over).deps, me, PR);
  assert.equal((await get({ truncated: true })).truncated, true);
  const big = await get({ files: [file("big", "x".repeat(20_001)), file("image.png"), file("a.ts", "@@")] });
  assert.equal(big.truncated, true);
  assert.deepEqual(big.files.map((f) => f.patch), [undefined, undefined, "@@"]);
  const many = await get({ files: Array.from({ length: 11 }, (_, i) => file(`f${i}`, "x".repeat(20_000))) });
  assert.equal(many.files.filter((f) => f.patch).length, 10);
  assert.equal(many.truncated, true);
});

test("someone else's row and a closed PR are not found", async () => {
  const { deps, built } = world();
  await assert.rejects(getFiles(deps, { id: "other", login: "o" }, PR), code("not_found"));
  await assert.rejects(submitReview(deps, { id: "other", login: "o" }, PR, { event: "approve", headSha: "sha1" }), code("not_found"));
  assert.equal(built(), 0);
  const closed = world({ open: false });
  await assert.rejects(submitReview(closed.deps, me, PR, { event: "approve", headSha: "sha1" }), code("not_found"));
  assert.deepEqual([closed.deleted, closed.posted], [[PR], []]);
});

test("a review is posted for the commit the user read", async () => {
  const { deps, posted } = world();
  assert.deepEqual(await submitReview(deps, me, PR, { event: "request_changes", body: " Add a test. ", headSha: "sha1" }), { url: "https://github.com/up/app/pull/7#r1" });
  await submitReview(deps, me, PR, { event: "approve", headSha: "sha1" });
  assert.deepEqual(posted, [
    { event: "REQUEST_CHANGES", body: "Add a test.", commitId: "sha1" },
    { event: "APPROVE", body: "", commitId: "sha1" },
  ]);
});

test("a review that makes no sense, or is of an older version, is never sent", async () => {
  const { deps, posted } = world();
  const send = (body: object) => submitReview(deps, me, PR, { headSha: "sha1", ...body });
  await assert.rejects(send({ event: "merge" }), code("invalid_request"));
  await assert.rejects(send({ event: "toString" }), code("invalid_request"));
  await assert.rejects(send({ event: "comment", body: "  " }), code("invalid_request"));
  await assert.rejects(send({ event: "request_changes" }), code("invalid_request"));
  await assert.rejects(send({ event: "comment", body: "x".repeat(MAX_REVIEW + 1) }), code("invalid_request"));
  await assert.rejects(send({ event: "approve", headSha: undefined }), code("invalid_request"));
  await assert.rejects(send({ event: "approve", headSha: "sha0" }), code("branch_moved"));
  assert.deepEqual(posted, []);
  const own = world({ role: "author" });
  await assert.rejects(submitReview(own.deps, me, PR, { event: "approve", headSha: "sha1" }), code("invalid_request", /your own/));
  assert.equal(own.built(), 0);
});

const PATCH = "@@ -3,2 +3,2 @@\n a\n-b\n+c";
const on = (line: unknown, side: unknown = "RIGHT", body: unknown = "Why?", path: unknown = "a.ts") => ({ path, line, side, body });

test("comments on lines go out in one request with the review", async () => {
  const { deps, posted } = world({ files: [file("a.ts", PATCH)] });
  await submitReview(deps, me, PR, { event: "comment", headSha: "sha1", comments: [on(4, "RIGHT", " Why? \n"), { ...on(4, "LEFT"), extra: 1 }, on(3)] });
  assert.deepEqual(posted, [{ event: "COMMENT", body: "", commitId: "sha1", comments: [on(4), on(4, "LEFT"), on(3)] }]);
});

test("a comment that isn't on a line the user read is refused, and nothing is posted", async () => {
  const send = async (comments: unknown, over: Parameters<typeof world>[0] = {}, event = "approve") => {
    const { deps, posted } = world({ files: [file("a.ts", PATCH), file("big.ts")], ...over });
    await assert.rejects(submitReview(deps, me, PR, { event, headSha: "sha1", comments }), (e) => {
      assert.ok(e instanceof ApiError);
      assert.equal(e.code, over.heads ? "branch_moved" : "invalid_request");
      return true;
    });
    assert.deepEqual(posted, []);
  };
  for (const wrong of [on(5), on(2), on(3, "MIDDLE"), on("4"), on(0), on(4.5), on(4, "RIGHT", " "), on(4, "RIGHT", "x".repeat(MAX_LINE_COMMENT + 1)), on(4, "RIGHT", "?", "b.ts"), on(4, "RIGHT", "?", "big.ts"), null, "x"]) {
    await send([on(4), wrong]);
  }
  await send("a.ts");
  await send(Array.from({ length: MAX_COMMENTS + 1 }, () => on(4)));
  await send([on(4)], { heads: ["sha2"] });
  // GitHub needs words for this one, whatever the lines say.
  await send([on(4)], {}, "request_changes");
  await send([], {}, "comment");
});

test("GitHub's refusals say what to do, and nothing is sent twice", async () => {
  const send = async (refuse: Error, check: (e: unknown) => boolean) => {
    const { deps, posted } = world({ refuse });
    await assert.rejects(submitReview(deps, me, PR, { event: "approve", headSha: "sha1" }), check);
    assert.equal(posted.length, 1);
  };
  await send(new GitHubError("no", 403), code("setup_incomplete", /GitHub App must be installed on up\/app.*on GitHub/));
  await send(new GitHubError("no", 404), code("setup_incomplete"));
  await send(new GitHubError("no", 422), code("invalid_request"));
  await send(new GitHubError("no answer", 0), code("github_error", /before you send it again/));
  await send(new GitHubError("slow", 403, { retryAfter: 9 }), (e) => e instanceof GitHubError && e.rateLimited);
  await send(new GitHubError("bad token", 401), (e) => e instanceof GitHubError && e.status === 401);
});

test("work on the branch of someone else's PR is refused before GitHub is asked", async () => {
  const { deps } = world();
  const branch = {
    pr: ownPrOnly(deps.store.getRow),
    store: { byRequestKey: async () => null, activeFor: async () => [] },
    github: async () => assert.fail("GitHub is not asked"),
  } as unknown as RunDeps;
  const refused = code("invalid_request", /Someone else opened/);
  await assert.rejects(startRun(branch, "u", PR, { instruction: "fix", requestKey: RUN }), refused);
  await assert.rejects(openSetupPull(branch as never, "u", PR), refused);
  await assert.rejects(updateBranch(branch as never, "u", PR), refused);
  await assert.rejects(branch.pr("u", PR), refused);
  assert.equal(await branch.pr("other", PR), null);
  assert.equal((await ownPrOnly(world({ role: "author" }).deps.store.getRow)("u", PR))?.number, 7);
});

test("a run that exists can still be read when its PR is now listed as someone else's", async () => {
  const { deps } = world();
  const head = { owner: "me", repo: "app", branch: "fix" };
  const commit = { sha: "s1", tree: "t", parents: ["b0", "m1"], message: "merge" };
  const runs = {
    // What runDeps gives /runs: the plain lookup.
    pr: deps.store.getRow,
    store: { get: async () => ({ id: RUN, prId: PR, state: "staged", stagedSha: "s1", handle: { head, stagingBranch: "prpocket/x", beforeSha: "b0" } }) },
    github: async () => ({
      getBranchSha: async () => "s1",
      compare: async () => ({ files: [file("a.ts", "@@")], truncated: false }),
      commitsSince: async () => [commit],
      getPull: async () => ({ baseBranch: "dev" }),
      contains: async () => true,
    }),
  } as unknown as RunDeps;
  const diff = await getDiff(runs, "u", RUN);
  assert.deepEqual([diff.stagedSha, diff.merge?.from], ["s1", "dev"]);
});
