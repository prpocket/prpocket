// Every endpoint in docs/API.md, sent through the functions as they are deployed. GitHub's sign-in
// has expired here, so this also shows that a token that can't be read never escapes as an unhandled error.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

const ID = "11111111-1111-4111-8111-111111111111";
type Handler = (request: Request) => Promise<Response>;
let handler: Handler;

/** A database where the user has a profile, refreshed a moment ago, and has nothing else. */
const stored: Record<string, unknown> = { profiles: { login: "octocat" }, inbox_syncs: { attempted_at: new Date().toISOString() } };
const rows = (data: unknown): object =>
  new Proxy({}, { get: (_, name) => (name === "then" ? (done: (answer: unknown) => void) => done({ data, error: null }) : () => rows(data)) });
Object.assign(globalThis, {
  Deno: {
    env: { get: (name: string) => (name === "TOKEN_ENCRYPTION_KEY" ? btoa("k".repeat(32)) : "https://backend.example") },
    serve: (h: Handler) => (handler = h),
  },
  fakeDatabase: () => ({
    auth: { getUser: async () => ({ data: { user: { id: ID } } }), admin: { deleteUser: async () => ({ error: null }) } },
    from: (table: string) => rows(stored[table] ?? null),
    rpc: () => rows(null),
  }),
});
registerHooks({
  resolve: (name, context, next) =>
    name.startsWith("npm:") ? { url: "data:text/javascript,export const createClient = globalThis.fakeDatabase", shortCircuit: true } : next(name, context),
});

const table = readFileSync(new URL("../../../docs/API.md", import.meta.url), "utf8").matchAll(/^\| `(GET|POST|PUT|DELETE) \/(\w+)([^`?]*)/gm);
const endpoints = [...table].map(([, method, name, rest]) => ({ method, name, rest })).filter((e) => e.name !== "watch" && !e.rest.includes("anthropic-key"));
const sample: Record<string, string> = { owner: "octocat", repo: "notes-app", number: "12", key: "WEB-12", thread: "PRRT_1" };

for (const name of new Set(endpoints.map((e) => e.name))) {
  test(`/${name} answers everything docs/API.md says it does`, async () => {
    await import(`../${name}/index.ts`);
    for (const { method, rest } of endpoints.filter((e) => e.name === name)) {
      const path = `/${name}${rest.replace(/:(\w+)/g, (_, part: string) => sample[part] ?? ID)}`;
      const response = await handler(new Request(`https://backend.example/functions/v1${path}`, { method, ...(method === "GET" ? {} : { body: "{}" }) }));
      const text = await response.text();
      assert.ok(!text.includes("no such endpoint"), `${method} ${path}: ${text}`);
      assert.notEqual(response.status, 500, `${method} ${path}`);
    }
  });
}

test("a request to remove a part of the account doesn't remove the account", async () => {
  // Loaded once more, because the tests above may have loaded another one since.
  await import("../me/index.ts?again");
  const remove = async (path: string) => (await handler(new Request(`https://backend.example/functions/v1/me${path}`, { method: "DELETE" }))).status;
  assert.deepEqual([await remove("/news"), await remove("/weather"), await remove("")], [400, 400, 204]);
});
