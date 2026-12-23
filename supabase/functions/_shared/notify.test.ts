import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError } from "./errors.ts";
import type { InboxDeps, PrRow } from "./inbox.ts";
import { type ChoiceRow, choicesFrom, choose, KINDS, mutePr, type NotifyStore, readChoices } from "./notify.ts";
import type { Notice } from "./push.ts";
import type { RunDeps, RunRow } from "./runs.ts";
import { INBOX_EVERY_MS, watch } from "./watch.ts";

const user = { id: "u", login: "octocat" };
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const refused = (code: string) => (e: unknown) => e instanceof ApiError && e.code === code;

/** Some pull requests on GitHub, what is stored of them, and a timer that looks at them. */
function world(count = 1) {
  const state = {
    now: Date.parse("2026-12-23T12:00:00Z"),
    synced: "2026-12-23T12:00:00Z",
    comment: null as string | null,
    updatedAt: "2026-12-20T00:00:00Z",
    mergeable: true as boolean | null,
    checks: ["passed"] as string[],
    run: "queued" as RunRow["state"],
    runOver: false,
    down: false,
    reads: 0,
  };
  const iso = () => new Date(state.now).toISOString();
  const pulls = () => Array.from({ length: count }, (_, i) => ({ owner: "octocat", repo: "notes-app", number: i + 1, title: "Dark mode", url: "u", updatedAt: state.updatedAt }));
  let rows: PrRow[] = pulls().map((p) => ({
    ...p, id: uuid(p.number), role: "author", author: null, factsUpdatedAt: state.updatedAt, checkedAt: iso(), visitedAt: null, muted: false, unmutedAt: null,
    facts: { headSha: "a", needsReply: false, approved: false, botReview: false, conflict: false, mergeablePending: false, checks: ["passed"] },
  }));
  const change = (id: string, patch: Partial<PrRow>) => void (rows = rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const github = {
    searchOpenPulls: async () => ({ pulls: pulls(), complete: true }),
    searchReviewPulls: async () => ({ pulls: [], complete: true }),
    glance: async () => [],
    getPull: async () => (state.reads++, { open: true, headSha: "a", mergeable: state.mergeable, title: "Dark mode", url: "u", updatedAt: state.updatedAt }),
    listChecks: async () => state.checks.map((s) => ({ name: "ci", state: s, url: "u" })),
    listIssueComments: async () => (state.comment ? [{ id: "1", author: "hubot-fan", isBot: false, body: "Why?", url: "u", at: state.comment }] : []),
    listReviewComments: async () => [], listReviews: async () => [], listCommits: async () => [],
  };
  const inbox = {
    now: () => state.now,
    github: async () => github,
    store: {
      claimSync: async () => ({ ok: true }), finishSync: async (_u: string, at: string) => void (state.synced = at), getSyncedAt: async () => state.synced,
      listRows: async () => rows.map((r) => ({ ...r })), getRow: async (_u: string, id: string) => rows.find((r) => r.id === id) ?? null,
      savePulls: async (_u: string, role: string) => { if (role === "author") for (const r of rows) change(r.id, { updatedAt: state.updatedAt }); },
      saveFacts: async (_u: string, id: string, u: Partial<PrRow>) => change(id, Object.fromEntries(Object.entries(u).filter(([, v]) => v !== undefined))),
      deleteRows: async () => {},
    },
  } as unknown as InboxDeps;

  // A run without a handle ends by its age, so nothing has to be asked.
  const run = () => ({ id: uuid(99), prId: uuid(1), requestKey: "k", instruction: "x", handle: null, state: state.run, mode: "change", follows: null, createdAt: state.runOver ? "2026-12-01T00:00:00Z" : iso() }) as unknown as RunRow;
  const runs = {
    now: () => state.now,
    store: {
      get: async () => { if (state.down) throw new Error("no answer"); return run(); },
      asideFor: async () => null,
      update: async (_u: string, _id: string, patch: Partial<RunRow>) => void (state.run = patch.state ?? state.run),
    },
  } as unknown as RunDeps;

  const chosen = new Map<string, ChoiceRow>();
  const store: NotifyStore = {
    choices: async () => choicesFrom([...chosen.values()]),
    choose: async (_u, kind, on, at) => {
      if (!on) chosen.set(kind, { kind, enabled: false, enabled_at: null });
      else if (chosen.get(kind)?.enabled === false) chosen.set(kind, { kind, enabled: true, enabled_at: new Date(at).toISOString() });
    },
    mute: async (_u, id, muted, at) => {
      if (muted) change(id, { muted });
      else if (rows.find((r) => r.id === id)?.muted) change(id, { muted, unmutedAt: new Date(at).toISOString() });
    },
    workingRuns: async () => (state.run === "queued" ? [uuid(99)] : []),
  };
  /** What the timer tells when it comes round `minutes` later. */
  const look = async (minutes = INBOX_EVERY_MS / 60_000) => {
    state.now += minutes * 60_000;
    const queue = [user];
    const told: Notice[] = [];
    await watch({
      store: { takeUser: async () => queue.shift() ?? null, tokensOf: async () => ["t"], forget: async () => {}, workingRuns: store.workingRuns, choices: store.choices },
      inbox: () => inbox, runs: () => runs, send: async (_t, notices) => (told.push(...notices), { gone: [] }), now: () => state.now,
    });
    return told.map((n) => n.data.kind);
  };
  const set = (kind: string, on: boolean) => choose({ store, runs, now: () => state.now }, user.id, { kind, on });
  const mute = (muted: boolean) => mutePr(store, inbox, user, uuid(1), { muted });
  const comment = () => void (state.comment = state.updatedAt = iso());
  return { state, look, set, mute, comment, store, inbox };
}

test("everything is on until it is turned off, and kinds nobody knows are ignored", async () => {
  const { set, store } = world();
  assert.deepEqual((await readChoices(store, "u")).kinds, { claude: true, comments: true, reviews: true, checks: true, conflicts: true, approvals: true });
  assert.equal((await set("checks", false)).kinds.checks, false);
  assert.equal((await set("checks", true)).kinds.checks, true);
  assert.deepEqual(Object.keys(choicesFrom([{ kind: "weather", enabled: false, enabled_at: null }])), [...KINDS]);
});

test("bad requests are refused, and so is a pull request that isn't the user's", async () => {
  const { set, store, inbox } = world();
  await assert.rejects(set("weather", true), refused("invalid_request"));
  await assert.rejects(set("checks", "no" as unknown as boolean), refused("invalid_request"));
  await assert.rejects(mutePr(store, inbox, user, uuid(1), {}), refused("invalid_request"));
  await assert.rejects(mutePr(store, inbox, user, uuid(7), { muted: true }), refused("not_found"));
});

test("what happened while a kind was off is not told once it is on, whether or not it was seen", async () => {
  for (const seen of [true, false]) {
    const { state, look, set, comment } = world(5);
    await set("comments", false);
    state.now += 60_000;
    comment();
    if (seen) assert.deepEqual(await look(), []);
    state.now += 60_000;
    await set("comments", true);
    assert.deepEqual([await look(), await look(), await look(40)], [[], [], []], `seen: ${seen}`);
  }
});

test("the same for a muted pull request, and other pull requests are still told", async () => {
  for (const seen of [true, false]) {
    const { state, look, mute, comment } = world(2);
    await mute(true);
    state.now += 60_000;
    comment();
    if (seen) assert.deepEqual(await look(), ["needs_reply"], "the other one");
    state.now += 60_000;
    await mute(false);
    assert.deepEqual([await look(), await look()], seen ? [[], []] : [["needs_reply"], []]);
  }
});

test("news after turning a kind on is told, also about a pull request that was not due to be read", async () => {
  const { state, look, set } = world();
  await set("conflicts", false);
  await look();
  await set("conflicts", true);
  const reads = state.reads;
  assert.deepEqual(await look(), []);
  assert.equal(state.reads, reads + 1, "read once more, to know how it is now");
  await look();
  assert.equal(state.reads, reads + 1, "and only once");
  state.mergeable = false;
  assert.deepEqual(await look(31), ["conflict"]);
});

test("a conflict from while it was off is not told when GitHub works it out late", async () => {
  const { state, look, set } = world();
  await set("conflicts", false);
  await set("conflicts", true);
  state.mergeable = null;
  assert.deepEqual(await look(), []);
  state.mergeable = false;
  assert.deepEqual(await look(), []);
});

test("choosing the same again keeps what is on as it was", async () => {
  const { state, look, set, mute } = world();
  await set("checks", true);
  await mute(false);
  state.checks = ["failed"];
  assert.deepEqual(await look(31), ["ci_failing"]);
});

test("Claude's result is told on a muted pull request, and not when Claude is off", async () => {
  const muted = world();
  await muted.mute(true);
  muted.state.runOver = true;
  assert.deepEqual(await muted.look(2), ["run"]);

  const off = world();
  await off.set("claude", false);
  off.state.runOver = true;
  assert.deepEqual(await off.look(2), []);
  assert.equal(off.state.run, "failed", "it is followed all the same");
});

test("a run that ended while Claude was off is settled before it is turned on", async () => {
  const { state, look, set } = world();
  await set("claude", false);
  state.runOver = true;
  await set("claude", true);
  assert.equal(state.run, "failed");
  assert.deepEqual(await look(2), []);

  const later = world();
  await later.set("claude", false);
  await later.set("claude", true);
  later.state.runOver = true;
  assert.deepEqual(await later.look(2), ["run"], "one that was still going is told");

  const down = world();
  await down.set("claude", false);
  down.state.down = true;
  assert.equal((await down.set("claude", true)).kinds.claude, true, "GitHub being away doesn't stop the choice");
});
