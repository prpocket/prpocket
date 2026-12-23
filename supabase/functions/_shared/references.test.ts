import assert from "node:assert/strict";
import { test } from "node:test";
import { bodyOf, addReference, handOver, type HandOverDeps, MAX_DATA } from "./references.ts";
import { githubKeys, type JobClaims, verifyJobToken } from "./references-token.ts";

const RUN = "33333333-3333-4333-8333-333333333333";
const NOW = Date.parse("2027-01-07T10:00:00Z");
const AUDIENCE = "https://backend.example/functions/v1/references";
const RSA = { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" };

// Keys made here stand in for GitHub's.
const github = await crypto.subtle.generateKey(RSA, true, ["sign", "verify"]);
const stranger = await crypto.subtle.generateKey(RSA, true, ["sign", "verify"]);
const jwk = { ...(await crypto.subtle.exportKey("jwk", github.publicKey)), kid: "k1" };
const encoded = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

const claims = {
  iss: "https://token.actions.githubusercontent.com", aud: AUDIENCE, iat: NOW / 1000 - 5, nbf: NOW / 1000 - 305, exp: NOW / 1000 + 295,
  repository: "octocat/notes-app", run_id: "77", actor_id: "583231", event_name: "workflow_dispatch",
  workflow_ref: "octocat/notes-app/.github/workflows/prpocket-fix.yml@refs/heads/main",
  job_workflow_ref: "octocat/notes-app/.github/workflows/prpocket-fix.yml@refs/heads/main",
};
async function signed(change: Record<string, unknown> = {}, { header = { alg: "RS256", kid: "k1" } as object, by = github } = {}) {
  const text = `${encoded(header)}.${encoded({ ...claims, ...change })}`;
  return `${text}.${Buffer.from(await crypto.subtle.sign(RSA, by.privateKey, new TextEncoder().encode(text))).toString("base64url")}`;
}
const verify = (token: string) => verifyJobToken(token, { key: async (kid) => (kid === "k1" ? jwk : null), audience: AUDIENCE, now: () => NOW });

test("a token GitHub signed for this server is accepted, with what it says", async () => {
  assert.deepEqual(await verify(await signed()), {
    repository: "octocat/notes-app", runId: "77", actorId: "583231", event: "workflow_dispatch", workflowRef: claims.workflow_ref, jobWorkflowRef: claims.job_workflow_ref,
  });
});

test("a token for someone else, out of date, changed or signed by anyone else is not", async () => {
  const seconds = NOW / 1000;
  for (const change of [
    { iss: "https://token.example" }, { iss: undefined }, { aud: "https://github.com/octocat" }, { aud: [AUDIENCE] }, { aud: undefined },
    { exp: seconds - 61 }, { exp: undefined }, { exp: "9999999999" }, { iat: seconds + 61 }, { iat: undefined }, { nbf: seconds + 61 },
  ]) {
    assert.equal(await verify(await signed(change)), null, JSON.stringify(change));
  }
  assert.equal(await verify(await signed({}, { by: stranger })), null);
  assert.equal(await verify(await signed({}, { header: { alg: "RS256", kid: "k2" } })), null);
  assert.equal(await verify(await signed({}, { header: { alg: "RS256" } })), null);
  for (const alg of ["none", "HS256", "RS512"]) assert.equal(await verify(await signed({}, { header: { alg, kid: "k1" } })), null, alg);

  const [head, , signature] = (await signed()).split(".");
  assert.equal(await verify(`${head}.${encoded({ ...claims, repository: "hubot/notes-app" })}.${signature}`), null);
  for (const token of ["", "a.b.c", "..", `${head}.${encoded(claims)}.`, `${head}.${encoded(null)}.${signature}`, "x".repeat(9_000)]) assert.equal(await verify(token), null, token.slice(0, 20));
});

test("GitHub's keys are remembered, and made-up ids don't ask for them again and again", async () => {
  let [asked, now, ok] = [0, NOW, true];
  const key = githubKeys({ fetch: async () => (asked++, Response.json({ keys: [jwk] }, { status: ok ? 200 : 503 })), now: () => now });
  assert.equal((await key("k1"))?.n, jwk.n);
  for (let i = 0; i < 5; i++) assert.equal(await key(`made-up-${i}`), null);
  assert.equal(asked, 1);
  now += 61_000;
  await key("k1");
  assert.equal(asked, 1);
  await key("made-up");
  assert.equal(asked, 2);
  now += 3_600_001;
  ok = false;
  await assert.rejects(key("k1"));
});

const good: JobClaims = { repository: "Octocat/notes-app", runId: "77", actorId: "583231", event: "workflow_dispatch", workflowRef: claims.workflow_ref, jobWorkflowRef: claims.job_workflow_ref };
const world = (change: Partial<JobClaims> = {}, title = `PRPocket ${RUN}`, place = "octocat/notes-app"): HandOverDeps => ({
  store: {
    userByGitHubId: async (id) => (id === 583231 ? "u" : id === 9 ? "other" : null),
    forRun: async (user, run) => (user === "u" && run === RUN ? { place, pictures: [{ data: "/9j/aaaa", frame: false }, { data: "/9j/bbbb", frame: true }] } : null),
  },
  verify: async (token) => (token === "good" ? { ...good, ...change } : null),
  title: async (user, repository, runId) => (user === "u" && repository === "Octocat/notes-app" && runId === "77" ? title : null),
});

test("a run gets its own pictures, in order", async () => {
  assert.deepEqual(await handOver(world(), "good", { run: RUN }), { files: [{ data: "/9j/aaaa" }, { data: "/9j/bbbb", frame: true }] });
});

test("nobody else gets them, and every refusal is the same", async (t) => {
  t.mock.method(console, "error", () => undefined);
  const other = claims.workflow_ref.replace("prpocket-fix", "other");
  const cases: [string, HandOverDeps, string, unknown][] = [
    ["no token", world(), "", RUN],
    ["no run", world(), "good", undefined],
    ["another user's run", world(), "good", "44444444-4444-4444-8444-444444444444"],
    ["another actor", world({ actorId: "9" }), "good", RUN],
    ["an unknown actor", world({ actorId: "1" }), "good", RUN],
    ["another repository", world({}, undefined, "octocat/other"), "good", RUN],
    ["another event", world({ event: "pull_request" }), "good", RUN],
    ["another workflow", world({ workflowRef: other }), "good", RUN],
    ["a workflow that is called from another", world({ jobWorkflowRef: other }), "good", RUN],
    ["another repository's workflow", world({ workflowRef: claims.workflow_ref.replace("octocat", "hubot") }), "good", RUN],
    ["a tag", world({ workflowRef: claims.workflow_ref.replace("heads", "tags") }), "good", RUN],
    ["an earlier run in the same repository", world({}, "PRPocket 44444444-4444-4444-8444-444444444444"), "good", RUN],
  ];
  for (const [name, deps, token, run] of cases) {
    await assert.rejects(handOver(deps, token, { run }), { code: "not_found", message: "no such run" }, name);
  }
});

test("only a JPEG of a sensible size is kept", async () => {
  const added: unknown[] = [];
  const store = { add: async (...args: unknown[]) => (added.push(args), "id") };
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString("base64");
  assert.deepEqual(await addReference(store, "u", { data: jpeg, frame: true }), { id: "id" });
  assert.deepEqual(added, [["u", { data: jpeg, frame: true }, 28]]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString("base64");
  for (const bad of [{}, { data: 1 }, { data: "" }, { data: png }, { data: "/9j/a" }, { data: "/9j/$(x)" }, { data: "/9j/\naaa" }, { data: jpeg, frame: "yes" }, { data: "/9j/".padEnd(MAX_DATA + 4, "A") }]) {
    await assert.rejects(addReference(store, "u", bad), { code: "invalid_request" });
  }
  assert.equal(added.length, 1);
});

test("a request without an honest length is not read to its end", async () => {
  let sent = 0;
  const endless = new ReadableStream({ pull: (to) => (sent++ > 1_000 ? to.close() : to.enqueue(new Uint8Array(100_000).fill(97))) });
  const post = (body: BodyInit) => new Request("https://x.test/references/fetch", { method: "POST", body, duplex: "half" } as RequestInit);
  await assert.rejects(() => bodyOf(post(endless)), /too large/);
  assert.ok(sent < 30, `${sent} pieces were read`);
  assert.deepEqual(await bodyOf(post('{"run":"\u00e9"}')), { run: "\u00e9" });
  for (const nothing of ["", "null", "{"]) assert.deepEqual(await bodyOf(post(nothing)), {});
});
