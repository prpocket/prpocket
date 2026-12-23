import assert from "node:assert/strict";
import { test } from "node:test";
import { knewWho, timed } from "./timing.ts";

test("puts the times on any answer, and says once that the server had to start", async () => {
  const request = new Request("https://x.test/prs");
  knewWho(request, 160);
  const first = timed(request, Response.json({ a: 1 }, { status: 429, headers: { "Retry-After": "3" } }), 100, 520.4);
  assert.equal(first.headers.get("Server-Timing"), "start;dur=100, user;dur=60, total;dur=420");
  assert.equal(first.status, 429);
  assert.equal(first.headers.get("Retry-After"), "3");
  assert.deepEqual(await first.json(), { a: 1 });
  const next = timed(new Request("https://x.test/"), Response.redirect("https://y.test/", 302), 600, 610);
  assert.equal(next.headers.get("Server-Timing"), "total;dur=10");
  assert.equal(next.headers.get("Location"), "https://y.test/");
  assert.equal(timed(request, new Response(null, { status: 204 }), 700, 701).status, 204);
});
