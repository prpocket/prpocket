import assert from "node:assert/strict";
import { test } from "node:test";

import { AGENT_LIST } from "./agents.ts";
import { gatherOf, markOf, RAYS, type Ray, WAVE_AT, waveOf } from "./mark.ts";

/** Points along the middle of a ray, between its two round ends. */
const spine = ({ angle, inner, length, width }: Ray) =>
  Array.from({ length: 11 }, (_, i) => {
    const at = inner + width / 2 + ((length - width) * i) / 10;
    const turn = (angle * Math.PI) / 180;
    return [at * Math.sin(turn), at * Math.cos(turn)] as const;
  });

for (const { id } of AGENT_LIST) {
  const rays = RAYS[id];

  test(`${id}: every ray stays inside the mark and apart from the others`, () => {
    for (const [i, ray] of rays.entries()) {
      assert.ok(ray.inner > 0 && ray.inner + ray.length <= 0.5, `ray ${i} leaves the mark`);
      assert.ok(ray.length >= ray.width, `ray ${i} is wider than long`);
      for (const other of rays.slice(i + 1)) {
        const gap = Math.min(...spine(ray).flatMap(([x, y]) => spine(other).map(([a, b]) => Math.hypot(x - a, y - b))));
        assert.ok(gap > (ray.width + other.width) / 2, `rays at ${ray.angle} and ${other.angle} touch`);
      }
    }
  });

  test(`${id}: rays appear one after the other, in times that only go up`, () => {
    const times = rays.map((_, i) => gatherOf(i, rays.length));
    for (const each of times) assert.ok(each.every((at, i) => i === 0 || at > each[i - 1]!));
    assert.ok(times.every((each, i) => i === 0 || each[1]! > times[i - 1]![1]!));
  });
}

test("a wave repeats without a jump and stays between its low and 1", () => {
  for (const { delay } of Object.values(RAYS).flat()) {
    const wave = waveOf(delay, 0.4);
    assert.equal(wave.length, WAVE_AT.length);
    assert.ok(Math.abs(wave[0]! - wave.at(-1)!) < 1e-9);
    assert.ok(wave.every((v) => v >= 0.4 - 1e-9 && v <= 1 + 1e-9));
  }
});

test("no two AIs have the same mark", () => {
  assert.equal(new Set(Object.values(RAYS).map((rays) => JSON.stringify(rays))).size, AGENT_LIST.length);
});

test("a run that waits, works or ended shows as that", () => {
  assert.deepEqual((["queued", "running", "unknown", "staged", "answered", "failed", "discarded"] as const).map(markOf), ["starting", "working", "working", "done", "done", "failed", "idle"]);
});
