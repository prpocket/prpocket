import { test } from "node:test";
import assert from "node:assert/strict";
import { type FoundSetup, forgetSetups, KEEP_SETUP_MS, type KeptSetup, placeOf, rememberedSetup, type SetupStore } from "./setups.ts";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const good: FoundSetup = { home: { owner: "me", repo: "app" }, setup: { ready: true, outdated: false, checks: [{ id: "secret", status: "ok", message: "" }] } };

function world() {
  const kept = new Map<string, { found: KeptSetup; checkedAt: string }>();
  const state = { found: good, looks: 0, now: NOW };
  const store: SetupStore = {
    get: async (u, p) => kept.get(u + p) ?? null,
    save: async (u, p, found, checkedAt) => void kept.set(u + p, { found, checkedAt }),
    forget: async (u) => kept.forEach((_, k) => k.startsWith(u) && kept.delete(k)),
  };
  const read = (user = "u", place = "own:me/app") => rememberedSetup(store, user, place, state.now, async () => (state.looks++, state.found));
  return { kept, state, store, read };
}

test("a complete setup is looked at once an hour, for each user and place", async () => {
  const { state, read, store } = world();
  assert.deepEqual([await read(), await read()], [good, good]);
  assert.equal(state.looks, 1);
  await read("other");
  await read("u", "for:me/app");
  assert.equal(state.looks, 3);
  state.now += KEEP_SETUP_MS;
  await read();
  assert.equal(state.looks, 4);
  await forgetSetups(store, "u");
  await read();
  assert.equal(state.looks, 5);
});

test("anything less than complete is looked at every time, so a fix shows at once", async () => {
  const { setup } = good;
  for (const found of [
    { ...good, home: null }, { ...good, setup: { ...setup, ready: false } }, { ...good, setup: { ...setup, outdated: true } },
    // GitHub could not be asked, which counts as ready elsewhere.
    { ...good, setup: { ready: true, checks: [{ id: "workflow-file" as const, status: "unknown" as const, message: "" }] } },
  ]) {
    const { state, read, kept } = world();
    state.found = found;
    assert.deepEqual([await read(), await read()], [found, found]);
    assert.deepEqual([state.looks, kept.size], [2, 0]);
  }
});

test("a newer workflow of ours is offered at once", async () => {
  const { state, read, kept } = world();
  await read();
  for (const row of kept.values()) row.found.workflow = "an older one";
  await read();
  assert.equal(state.looks, 2);
});

test("a store that fails costs nothing but time", async () => {
  const broken = async () => { throw new Error("down"); };
  const store: SetupStore = { get: broken, save: broken, forget: broken };
  assert.deepEqual(await rememberedSetup(store, "u", placeOf(true, { owner: "Me", repo: "App" }), NOW, async () => good), good);
  await forgetSetups(store, "u");
  assert.equal(placeOf(false, { owner: "Me", repo: "App" }), "for:me/app");
});

test("a setup remembered for one agent doesn't hide that another one's key was just saved", async () => {
  const { store } = world();
  const checks = good.setup.checks;
  const place = placeOf(true, { owner: "me", repo: "app" });
  const read = (agents: ("claude" | "codex")[], agent: "claude" | "codex") => rememberedSetup(store, "u", place, NOW, async () => ({ ...good, setup: { ready: true, version: 8, agents, checks } }), agent);
  assert.deepEqual((await read(["claude"], "claude")).setup.agents, ["claude"]);
  assert.deepEqual((await read(["claude"], "codex")).setup.agents, ["claude"]);
  assert.deepEqual((await read(["claude", "codex"], "codex")).setup.agents, ["claude", "codex"]);
  // Now that one is remembered, also for the other.
  assert.deepEqual((await read([], "claude")).setup.agents, ["claude", "codex"]);
});
