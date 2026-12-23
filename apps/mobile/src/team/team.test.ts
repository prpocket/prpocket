import assert from "node:assert/strict";
import { test } from "node:test";

import type { RunLine, SetupReport } from "../inbox/types.ts";
import {
  checkLabel, costNote, entriesOf, helpersHere, matchesTeam, NO_PICK, readPick, resultOf, runsNeeded, takesTeam, type TeamLine, teamLabel, teamNote, teamOn, type TeamTask, type TeamView, trackOf, turnsOf,
} from "./team.ts";

const all = { planner: "claude", coder: "codex", reviewer: "gemini" } as const;
const about = { kind: "pr", owner: "octocat", repo: "notes-app", number: 12, title: "Share a note" } as const;
const line = (more: Partial<TeamLine> = {}): TeamLine => ({ id: "t", prId: "p", about, state: "working", role: "coder", helpers: all, asked: "Rename it", createdAt: "2026-12-23T08:00:00Z", updatedAt: "2026-12-23T08:00:00Z", ...more });
const task = (role: TeamTask["role"], more: Partial<TeamTask> = {}): TeamTask => ({ role, agent: "claude", state: "done", startedAt: "2026-12-23T08:00:00Z", ...more });
const view = (tasks: TeamTask[], more: Partial<TeamView> = {}): TeamView => ({ ...line(more), task: "Rename it", rounds: 0, maxRounds: 2, tasks, ...more });
const run = (id: string, more: Partial<RunLine> = {}): RunLine => ({ id, prId: "p", mode: "change", state: "confirmed", createdAt: "2026-12-23T07:00:00Z", asked: id, ...more });
const setup = (more: Partial<SetupReport> = {}): SetupReport => ({ ready: true, version: 10, agents: ["claude", "codex"], checks: [], ...more });
const FAILED = { state: "failed", output: "1 failed" } as const;

test("says before the start how many runs a team uses", () => {
  assert.deepEqual(runsNeeded(all), { least: 3, most: 7 });
  assert.deepEqual(runsNeeded({ ...all, planner: null }), { least: 2, most: 6 });
  assert.deepEqual(runsNeeded({ ...all, planner: null, reviewer: null }), { least: 1, most: 3 });
  assert.equal(costNote({ planner: "claude", coder: "claude", reviewer: "claude" }), "Uses 3 to 7 runs of your Claude limits.");
  assert.equal(costNote(all), "Uses 3 to 7 runs, shared by Claude, Codex and Gemini.");
  assert.equal(costNote({ ...all, planner: null }), "Uses 2 to 6 runs, shared by Codex and Gemini.");
});

test("what the phone kept is checked before it counts", () => {
  assert.deepEqual(readPick(JSON.stringify({ team: true, helpers: all })), { team: true, helpers: all });
  assert.deepEqual(readPick(JSON.stringify({ team: true, helpers: { ...all, planner: null, reviewer: "someone" } })).helpers, { planner: null, coder: "codex", reviewer: null });
  for (const stored of [null, "", "{", "3", '{"helpers":{"coder":"x"}}']) assert.deepEqual(readPick(stored), NO_PICK, String(stored));
});

test("the AI the user works with does everything until they choose, and stands in for one without a key here", () => {
  assert.deepEqual(helpersHere(NO_PICK, "codex", setup()), { planner: "codex", coder: "codex", reviewer: "codex" });
  assert.deepEqual(helpersHere({ team: true, helpers: all }, "claude", setup()), { planner: "claude", coder: "codex", reviewer: "claude" });
  assert.deepEqual(helpersHere({ team: true, helpers: { ...all, reviewer: null } }, "claude", undefined), { ...all, reviewer: null });
  assert.deepEqual([takesTeam(setup()), takesTeam(setup({ version: 9 })), takesTeam(undefined)], [true, false, false]);
});

test("the Tester's part of a run is a turn of its own", () => {
  const stages = (label: string) => [{ label: "Making the change", state: "done" as const }, { label, state: "running" as const, startedAt: "2026-12-23T08:05:00Z" }];
  const parts = (tasks: TeamTask[]) => turnsOf({ tasks }).map((t) => [t.part, t.state, t.label]);
  assert.deepEqual(turnsOf({ tasks: [task("coder", { state: "working", stages: stages("Checking the result") })] })[0].step, "Checking the result");
  assert.deepEqual(parts([task("coder", { state: "working", stages: stages("Running the project's check") })]), [["coder", "done", "Made the change"], ["tester", "working", "Running the project's check"]]);
  assert.deepEqual(parts([task("planner"), task("coder", { check: FAILED }), task("coder", { because: "check", state: "working" })]), [
    ["planner", "done", "Wrote a plan"], ["coder", "done", "Made the change"], ["tester", "failed", "The project's check failed"], ["coder", "working", "Fixing what the check found"],
  ]);
  assert.deepEqual(parts([task("coder", { check: { ...FAILED, older: true } }), task("reviewer", { verdict: { ready: false, points: ["a", "b"] } })]).slice(1), [
    ["tester", "done", "The check failed, as it did before this change"], ["reviewer", "done", "Wants 2 things fixed"],
  ]);
  assert.deepEqual(parts([task("reviewer"), task("coder", { state: "failed", check: FAILED })]).map((p) => p[2]), ["Gave no clear verdict", "Could not finish"]);
  assert.match(checkLabel({ state: "not-run", reason: "unknown" }), /could not run/);
});

test("the track shows who had a turn, and who waits for one again after a fix", () => {
  const states = (team: TeamView) => trackOf(team).map((s) => s.state);
  const reviewed = [task("planner"), task("coder", { check: { state: "passed" } }), task("reviewer", { verdict: { ready: false, points: ["a"] } })];
  assert.deepEqual(states(view([task("planner", { state: "working" })])), ["working", "waiting", "waiting", "waiting"]);
  assert.deepEqual(states(view([...reviewed, task("coder", { state: "working", because: "review" })])), ["done", "working", "waiting", "waiting"]);
  assert.deepEqual(states(view(reviewed, { state: "done", why: "open" })), ["done", "done", "done", "done"]);
  assert.deepEqual(trackOf(view([task("coder", { state: "stopped" })], { state: "stopped", helpers: { planner: null, coder: "codex", reviewer: null } })), [{ part: "coder", agent: "codex", state: "stopped" }, { part: "tester", state: "left" }]);
});

test("the end says only what is certain", () => {
  const checked = (check: TeamTask["check"], more: Partial<TeamView> = {}) => teamNote(view([task("coder", { check }), task("reviewer", { verdict: { ready: true, points: [] } })], { state: "done", why: "ready", ...more }));
  assert.equal(checked({ state: "passed" }), "The project's check passed and the Reviewer found nothing to fix. Nothing is pushed until you do it.");
  assert.equal(checked({ state: "not-run" }), "The project's check says nothing certain, but the Reviewer found nothing to fix. Nothing is pushed until you do it.");
  assert.equal(checked({ state: "passed" }, { helpers: { ...all, reviewer: null } }), "The project's check passed. Nothing is pushed until you do it.");
  assert.equal(teamNote(view([task("coder")], { state: "stopped", why: "user" })), "Nothing was pushed.");
  assert.match(teamNote(view([task("coder")], { state: "stopped", why: "user", change: { runId: "r", state: "staged" } })), /is kept/);
  assert.equal(teamLabel(line({ state: "done", why: "taken" })), "You went on with it yourself");
  assert.equal(teamLabel(line({ because: "review" })), "The Coder is fixing what the review found");
  // The review was of the version before the fix.
  assert.deepEqual(resultOf({ tasks: [task("coder"), task("reviewer", { verdict: { ready: false, points: ["a"] } }), task("coder", { check: FAILED })] }), { check: FAILED, reviewed: false });
});

test("a team is one line, and waits for the user only when it needs them", () => {
  const teams = [
    line({ id: "a" }), line({ id: "b", state: "plan" }), line({ id: "c", state: "done", why: "open" }), line({ id: "d", state: "done", why: "pushed" }), line({ id: "e", state: "done", why: "pushed", createdAt: "2026-12-01T08:00:00Z" }),
  ];
  const lists = {
    waiting: [run("c2", { team: "c", state: "staged" }), run("mine", { state: "staged" })], working: [run("a1", { team: "a", state: "running" })],
    items: [run("d2", { team: "d" }), run("d1", { team: "d", mode: "ask" }), run("x", { team: "gone" }), run("old")], more: true, filter: null,
  };
  const keys = ({ waits, works, ended }: ReturnType<typeof entriesOf>) => [waits, works, ended].map((list) => list.map((e) => e.key));
  assert.deepEqual(keys(entriesOf(lists, teams)), [["b", "c", "mine"], ["a"], ["d", "x", "old"]]);
  assert.deepEqual(keys(entriesOf({ ...lists, more: false }, teams))[2], ["d", "x", "old", "e"]);
  assert.deepEqual(keys(entriesOf({ ...lists, filter: "questions" }, teams))[2], ["x", "old"]);
  assert.deepEqual(keys(entriesOf(lists, []))[0], ["c2", "mine"], "an older backend has no teams");
  assert.deepEqual([matchesTeam(teams[1], "plan notes-app"), matchesTeam(teams[1], "gemini"), matchesTeam(teams[1], "other")], [true, true, false]);
});

test("a page shows the team that is on it, and one whose change still waits", () => {
  const done = line({ id: "c", state: "done", why: "ready" });
  assert.equal(teamOn([line({ prId: "other" }), line()], "p", null)?.id, "t");
  assert.equal(teamOn([done], "p", { team: "c", state: "staged" })?.id, "c");
  assert.equal(teamOn([done], "p", { team: "c", state: "confirmed" }), undefined);
  assert.equal(teamOn([done], "p", null), undefined);
});
