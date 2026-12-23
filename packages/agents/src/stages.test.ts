import { test } from "node:test";
import assert from "node:assert/strict";
import { failureReason, type JobStep, stagesOf } from "./stages.ts";

const at = (s: number) => new Date(Date.UTC(2026, 11, 22, 13, 0, s)).toISOString();
const step = (name: string, from: number, to: number | null, conclusion: string | null = to === null ? null : "success"): JobStep => ({
  name, status: to === null ? "in_progress" : "completed", conclusion, startedAt: at(from), completedAt: to === null ? null : at(to),
});
const brief = (steps: JobStep[]) => stagesOf(steps).map((s) => [s.label, s.state, s.seconds]);

test("a run that has no machine yet is starting", () => {
  assert.deepEqual(brief([]).slice(0, 2), [["Starting a machine", "running", undefined], ["Getting your code", "waiting", undefined]]);
});

test("a real failed run, step by step", () => {
  const steps = [
    step("Set up job", 0, 2), step("Refuse the default branch", 2, 2, "skipped"), step("Run actions/checkout@v6", 2, 12),
    step("Fetch the original project's latest code", 12, 17), step("Run actions/setup-node@v6", 17, 20), step("Install dependencies", 20, 64),
    step("Run anthropics/claude-code-action@v1", 64, 79, "failure"), step("Pass on Claude's closing message", 79, 79),
    step("Check that a new commit reached the staging branch", 79, 79, "skipped"), step("Post Run actions/checkout@v6", 79, 90),
  ];
  assert.deepEqual(brief(steps), [
    ["Starting a machine", "done", 2], ["Getting your code", "done", 15], ["Preparing the project", "done", 47],
    ["Making the change", "failed", 15], ["Checking the result", "done", 0],
  ]);
});

test("a stage the project lacks is dropped once the run is past it", () => {
  const steps = [step("Set up job", 0, 2), step("Run actions/checkout@v6", 2, 4), step("Run anthropics/claude-code-action@v1", 4, null)];
  assert.deepEqual(brief(steps).map((s) => [s[0], s[1]]), [
    ["Starting a machine", "done"], ["Getting your code", "done"], ["Making the change", "running"], ["Checking the result", "waiting"],
  ]);
});

test("the project's check is a stage of its own, only when it was asked for", () => {
  const steps = [
    step("Set up job", 0, 2), step("Run actions/checkout@v6", 2, 4), step("Run anthropics/claude-code-action@v1", 4, 60),
    step("Check that a new commit reached the staging branch", 60, 61), step("Get the finished change for the project's check", 70, 72),
    step("Set up Node for the project's check", 72, 73), step("Run the project's check", 73, null),
  ];
  assert.deepEqual(stagesOf(steps, true).map((s) => [s.label, s.state]), [
    ["Starting a machine", "done"], ["Getting your code", "done"], ["Making the change", "done"], ["Checking the result", "done"], ["Running the project's check", "running"],
  ]);
  assert.equal(stagesOf(steps).length, 4);
  assert.equal(stagesOf([], true).at(-1)?.state, "waiting");
});

test("a failed run names its step, and suggests trying again only when Claude had not started", () => {
  const at = (name: string) => failureReason("failure", [
    { name: "Set up job", status: "completed", conclusion: "success", startedAt: null, completedAt: null },
    { name, status: "completed", conclusion: "failure", startedAt: null, completedAt: null },
  ]);
  assert.match(at("Fetch the original project's latest code"), /"Getting your code".*try again/);
  assert.match(at("Run anthropics/claude-code-action@v1"), /while making the change/);
  const logged = (error: string, ask = false) => failureReason("failure", [{ name: "Run anthropics/claude-code-action@v1", status: "completed", conclusion: "failure", startedAt: null, completedAt: null }], "Claude", { logged: error, ask });
  assert.equal(logged("Action failed with error: It broke\nmore", true), "Claude stopped with an error while looking for the answer. GitHub's log says: It broke");
  assert.ok(logged("x".repeat(900)).length < 400);
  assert.match(at("Check that a new commit reached the staging branch"), /no change reached GitHub/);
  assert.match(at("Refuse the default branch"), /another branch/);
  assert.match(failureReason("failure", []), /did not say at which step/);
  assert.match(failureReason("cancelled", []), /stopped before it finished/);
});
