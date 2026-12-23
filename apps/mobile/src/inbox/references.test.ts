import assert from "node:assert/strict";
import { test } from "node:test";

import { AGENTS } from "../agents.ts";
import { blockedBy, fittingIn, frameTimes, MAX_FRAMES, type Reference, roomFor, uploadNote } from "./references.ts";

const item = (kind: Reference["kind"]): Reference => ({ key: kind, kind, uri: "u", files: ["d"] });

test("six pictures and one video fit, and the rest stays behind", () => {
  assert.deepEqual(roomFor([]), { pictures: 6, video: true });
  assert.deepEqual(roomFor([item("picture"), item("video")]), { pictures: 5, video: false });
  const picked = [{ type: "image", n: 1 }, { type: "video", n: 2 }, { type: "image", n: 3 }, { type: "video", n: 4 }, { n: 5 }];
  assert.deepEqual(fittingIn(picked, { pictures: 2, video: true }), { pictures: [picked[0], picked[2]], video: picked[1], left: true });
  assert.deepEqual(fittingIn(picked.slice(1, 2), { pictures: 6, video: false }), { pictures: [], video: null, left: true });
  assert.equal(fittingIn(picked.slice(0, 2), { pictures: 6, video: true }).left, false);
});

test("the moments of a video are inside of it, in order, and never too many", () => {
  assert.deepEqual(frameTimes(2), [0.5, 1.5]);
  assert.deepEqual(frameTimes(0.2), [0.1]);
  for (const seconds of [0.4, 3, 7.6, 600]) {
    const times = frameTimes(seconds);
    assert.ok(times.length >= 1 && times.length <= MAX_FRAMES && times.every((t, i) => t >= 0 && t < seconds && (i === 0 || t > times[i - 1])), String(seconds));
  }
  for (const unknown of [0, NaN, Infinity, -1]) assert.deepEqual(frameTimes(unknown), [0]);
});

test("pictures need the newer workflow, and never go along on someone else's pull request", () => {
  const setup = { ready: true, checks: [] };
  assert.equal(blockedBy({ setup: { ...setup, version: 9 } }), null);
  assert.equal(blockedBy({ setup: { ...setup, version: 8 } }), "workflow");
  assert.equal(blockedBy({ setup }), "workflow", "an older backend doesn't know them either");
  assert.equal(blockedBy({ setup: { ...setup, version: 9 }, readOnly: true }), "others");
  assert.equal(blockedBy({}), null, "then the server says it");
  assert.equal(blockedBy({ setup: { ...setup, ready: false } }), null, "setting it up brings the newest one");
});

test("the user is told who gets the pictures", () => {
  assert.match(uploadNote(AGENTS.claude), /for this run only.*Anthropic.*can be public/);
  assert.match(uploadNote(AGENTS.codex), /OpenAI/);
  assert.match(uploadNote(AGENTS.gemini), /Google.*free key/);
});
