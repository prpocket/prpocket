import assert from "node:assert/strict";
import { test } from "node:test";
import { type Later, laterChoices, MAX_LATER, putOff, readLater, splitPlan, tidyLater } from "./later.ts";
import type { PrSummary } from "./types.ts";

const pr = (id: string, badges: PrSummary["badges"] = ["ci_failing"], updatedAt = "2026-12-22T10:00:00Z"): PrSummary => ({ id, owner: "octocat", repo: "notes-app", number: 1, title: id, url: "", badges, updatedAt });
// Local times, as the phone's clock shows them. 23 December 2026 is a Wednesday.
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();
const NOW = at(23, 15, 30);
const times = (now: number) => Object.fromEntries(laterChoices(now).map(({ label, until }) => [label, until]));

test("the choices give a time on the user's own clock", () => {
  assert.deepEqual(times(NOW), { "Later today": at(23, 19, 30), "Tomorrow morning": at(24, 8), "Next week": at(28, 8), "When something changes": null });
  assert.equal(times(at(28, 7))["Next week"], new Date(2027, 0, 4, 8).getTime(), "on a Monday it is the one after");
  assert.equal(times(at(26, 9))["Next week"], at(28, 8));
});

test("late in the evening it doesn't say today, and on a Sunday next week is tomorrow", () => {
  assert.deepEqual(Object.keys(times(at(23, 22))), ["In 4 hours", "Tomorrow morning", "Next week", "When something changes"]);
  assert.deepEqual(Object.keys(times(at(27, 10))), ["Later today", "Tomorrow morning", "When something changes"]);
});

test("one that is put off leaves the plan, and the next one takes its place", () => {
  const plan = [pr("a"), pr("b")];
  const { wanted, off } = splitPlan(plan, putOff([], plan[0], at(24, 8)));
  assert.deepEqual([wanted, off], [[plan[1]], [plan[0]]]);
});

test("it comes back when its time is over, not before", () => {
  const later = putOff([], pr("a"), at(24, 8));
  assert.equal(tidyLater(later, [pr("a")], at(24, 7, 59)), later);
  assert.deepEqual(tidyLater(later, [pr("a")], at(24, 8)), []);
  assert.deepEqual(tidyLater(later, [], at(24, 8)), []);
});

test("a time no choice could give is dropped, such as after the clock was wrong", () => {
  assert.deepEqual(tidyLater(putOff([], pr("a"), at(23, 0) + 30 * 86_400_000), [pr("a")], NOW), []);
});

test("a new urgent badge brings it back whatever the time, other news doesn't", () => {
  const later = putOff([], pr("a", ["ci_failing"]), at(28, 8));
  for (const badge of ["needs_reply", "conflict"] as const) {
    const worse = pr("a", ["ci_failing", badge]);
    assert.deepEqual(tidyLater(later, [worse], NOW), []);
    assert.deepEqual(splitPlan([worse], later).wanted, [worse], "at once, before the list is tidied");
  }
  assert.equal(tidyLater(later, [pr("a", ["ci_failing", "bot_review"], "2026-12-23T09:00:00Z")], NOW), later);
});

test("checks that passed meanwhile and fail again bring it back", () => {
  const passed = tidyLater(putOff([], pr("a", ["ci_failing", "bot_review"]), at(28, 8)), [pr("a", ["bot_review"])], NOW);
  assert.deepEqual(passed.map((one) => one.badges), [["bot_review"]]);
  assert.deepEqual(tidyLater(passed, [pr("a", ["ci_failing", "bot_review"])], NOW), []);
});

test("until something changes: any change of its date or badges ends it, and time alone doesn't", () => {
  const later = putOff([], pr("a", ["ci_failing", "conflict"]), null);
  assert.equal(tidyLater(later, [pr("a", ["conflict", "ci_failing"])], NOW + 1e12), later);
  assert.deepEqual(tidyLater(later, [pr("a", ["conflict"])], NOW), []);
  assert.deepEqual(tidyLater(later, [pr("a", ["ci_failing", "conflict"], "2026-12-23T09:00:00Z")], NOW), []);
});

test("one that is not loaded stays put off", () => {
  const later = putOff([], pr("a"), null);
  assert.equal(tidyLater(later, [pr("b")], NOW), later);
});

test("putting off again replaces the old time, and only the newest are kept", () => {
  assert.deepEqual(putOff(putOff([], pr("a"), 1), pr("a"), 2).map((one) => one.until), [2]);
  let later: Later[] = [];
  for (let i = 0; i <= MAX_LATER; i++) later = putOff(later, pr(`p${i}`), null);
  assert.equal(later.length, MAX_LATER);
  assert.equal(later[0].id, `p${MAX_LATER}`);
});

test("damaged storage is read as far as it makes sense", () => {
  const good = putOff([], pr("a"), null);
  assert.deepEqual(readLater(JSON.stringify(good)), good);
  for (const bad of [null, "", "{", "{}", "null", "3"]) assert.deepEqual(readLater(bad), []);
  assert.deepEqual(readLater(JSON.stringify([null, 1, "a", {}, { ...good[0], until: "soon" }, { ...good[0], until: undefined }, { ...good[0], badges: [1] }, { ...good[0], badges: "x" }, ...good])), good);
});
