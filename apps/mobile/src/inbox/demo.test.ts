import assert from "node:assert/strict";
import { test } from "node:test";

import { nameless, pageOf, progressOf } from "./assigned.ts";
import { createDemo, DEMO_RUN_MS } from "./demo.ts";
import { resultOf, turnsOf } from "../team/team.ts";
import { weekText } from "../profile/merged.ts";
import { dayName, offsetOf, readProfile } from "../profile/profile.ts";
import { parsePatch } from "./logic.ts";
import { canCompare } from "./tries.ts";
import { SECOND_OPINION } from "./models.ts";
import { writeInstruction, writtenText } from "./pull-text.ts";

function world() {
  let time = Date.parse("2026-12-23T10:00:00Z");
  let writes = 0;
  const demo = createDemo({ now: () => time, delay: 0, onWrite: () => writes++ });
  return { demo, wait: (ms = DEMO_RUN_MS) => (time += ms), writes: () => writes };
}
const notes = { owner: "octocat", repo: "notes-app" };

test("everything the lists show can be opened, and nothing links to a made-up address", async () => {
  const { demo } = world();
  const seen: unknown[] = [];
  for (const role of ["author", "reviewer"] as const) for (const pr of (await demo.list(undefined, role)).items) seen.push(pr, await demo.get(pr.id));
  const { items, issues } = await demo.listProjects();
  for (const i of issues ?? []) seen.push(await demo.getIssue(i.id));
  for (const project of items) {
    const board = await demo.getBoard(project);
    seen.push(board);
    for (const p of board.pulls) seen.push(await demo.get((await demo.openPull(project, p.number)).id));
    for (const i of board.issues) seen.push(await demo.getIssue((await demo.openIssue(project, i.number)).id));
    for (const t of (await demo.listTickets(project, {})).tickets) seen.push(await demo.getIssue((await demo.openTicket(project, t.key)).id));
  }
  const history = await demo.listRuns({});
  for (const run of [...(history.waiting ?? []), ...history.items]) seen.push(await demo.getRun(run.id));
  assert.ok(seen.length > 25);
  assert.deepEqual(new Set(JSON.stringify(seen).match(/https:\/\/[\w./-]+/g)), new Set(["https://github.com/prpocket/prpocket"]));
});

test("assigned work is marked, and tickets join it once the user said who they are in Jira", async () => {
  const { demo } = world();
  const read = async () => (await demo.listAssigned())!;
  const first = await read();
  assert.deepEqual(first.items.map((i) => progressOf(i).map((p) => p.own)), [[], [true], [false], []]);
  assert.equal(pageOf(first.items[1])?.id, "demo-d");
  assert.deepEqual([nameless(first).length, first.problems], [1, []]);
  await assert.rejects(demo.setJiraPerson(notes, "Nobody"), { code: "invalid_request" });

  await demo.setJiraPerson(notes, (await demo.listJiraPeople(notes)).people.find((p) => p.name === "Mona Lisa")!.id);
  const second = await read();
  assert.deepEqual([nameless(second), second.items.length, second.items[0].ticket], [[], 5, "NOTE-9"]);
  await demo.openTicket(notes, "NOTE-9");
  assert.equal((await read()).items[0].startedId, "demo-NOTE-9");

  await demo.setJiraPerson(notes, "hubot");
  const failed = await read();
  assert.deepEqual([failed.problems.length, failed.items.length, (await read()).problems.length], [1, 4, 0]);
  await demo.setJiraPerson(notes, null);
  assert.equal(nameless(await read()).length, 0);
});

test("everyone in the demo has a profile that the app can read", async () => {
  const { demo, writes } = world();
  const mine = await demo.getProfile();
  assert.deepEqual(readProfile(mine), mine);
  const { from, counts } = mine.contributions!;
  assert.deepEqual([mine.isYou, dayName(from, counts.length - 1), offsetOf(from)], [true, "23 Dec", 0]);
  assert.ok(counts.every((c, i) => (c === 0) === (mine.contributions!.levels[i] === "0")));
  assert.match(weekText((await demo.listMerged())!, Date.parse("2026-12-23T12:00:00Z"))!, /3 pull requests merged/);
  const other = await demo.getProfile("hubot");
  assert.deepEqual([other.isYou, other.pinnedByStars, other.pulls], [false, true, undefined]);
  await assert.rejects(demo.getProfile("nobody"), { code: "not_found" });
  assert.equal(writes(), 0);
});

test("Claude seems to work, the change can be read and pushed, and the pull request is better for it", async () => {
  const { demo, wait, writes } = world();
  await demo.discardRun("demo-run-2");
  const { id } = await demo.startRun("demo-a", "Rename it", "k");
  assert.equal((await demo.startRun("demo-a", "Rename it", "k")).id, id, "a retry starts nothing");
  wait(DEMO_RUN_MS / 2);
  const working = await demo.getRun(id);
  assert.deepEqual([working.state, working.stages?.map((s) => s.state)], ["running", ["done", "done", "running", "waiting"]]);
  await assert.rejects(demo.startRun("demo-a", "And this", "k2"), { code: "run_active" });
  wait();
  const staged = await demo.getRun(id);
  assert.match(staged.report?.summary ?? "", /This is the demo/);
  const diff = await demo.getDiff(id);
  for (const file of diff.files) {
    const lines = (file.patch ?? "").split("\n").slice(1);
    assert.deepEqual([lines.filter((l) => l.startsWith("+")).length, lines.filter((l) => l.startsWith("-")).length], [file.additions, file.deletions]);
    assert.ok(lines.every((l) => /^[ +-]/.test(l)) && parsePatch(file.patch ?? "").length > 0);
  }
  assert.equal((await demo.confirmRun(id, diff.stagedSha)).state, "confirmed");
  assert.deepEqual((await demo.get("demo-a")).badges, []);
  assert.ok(writes() > 0);
});

test("release notes: since a release, without one, and with nothing merged", async () => {
  const { demo, writes } = world();
  const [since, without, none] = await Promise.all(["notes-app", "ui-kit", "api-server"].map((repo) => demo.getReleaseNotes({ owner: "octocat", repo })));
  assert.deepEqual([since.release?.tag, without.release, none.total, none.markdown], ["v1.4", undefined, 0, ""]);
  for (const { total, groups, thanks, markdown } of [since, without]) {
    const pulls = groups.flatMap((g) => g.pulls);
    assert.equal(pulls.length, total);
    assert.ok(pulls.every((p) => markdown.includes(p.title)) && thanks.every((login) => markdown.includes(`@${login}`)));
  }
  assert.equal(writes(), 0);
});

test("the inbox can be read, tidied up, and hears when the AI is done", async () => {
  const { demo, wait } = world();
  const { items, unread } = await demo.listNews({});
  assert.equal(items.filter((n) => !n.read).length, unread);
  for (const item of items) assert.ok(item.teamId ? await demo.getTeam(item.teamId) : item.runId ? await demo.getRun(item.runId) : await demo.get(item.prId), item.text);
  await demo.startRun("demo-b", "Why?", "k", { mode: "ask" });
  wait();
  const [newest] = (await demo.listNews({ unread: true })).items;
  assert.equal(newest.text, "Claude answered your question");
  await demo.markNews({ ids: [newest.id], as: "done" });
  await demo.markNews({ until: items[0].at, as: "read" });
  assert.deepEqual(await demo.listNews({ unread: true }), { items: [], unread: 0 });
  assert.equal((await demo.listNews({})).items.length, items.length);
});

test("pictures go along, and a workflow that is too old for them can be seen", async () => {
  const { demo } = world();
  const ids = [await demo.addReference("/9j/", false), await demo.addReference("/9j/", true)].map((r) => r.id);
  assert.notEqual(ids[0], ids[1]);
  assert.equal((await demo.startRun("demo-c", "Do what the chat says", "k", { references: ids })).references, 2);
  assert.equal((await demo.get("demo-e")).setup.version, 8);
});

test("a team plans, waits for the user, fixes a failed check, and the change is pushed like any other", async () => {
  const { demo, wait } = world();
  const helpers = { planner: "claude", coder: "codex", reviewer: "gemini" } as const;
  const { id } = await demo.startTeam({ issueId: "demo-i209", instruction: "Support dark mode", requestKey: "k", helpers, references: ["p1"] });
  assert.equal((await demo.startTeam({ issueId: "demo-i209", instruction: "Support dark mode", requestKey: "k", helpers })).id, id, "a retry starts nothing");
  await assert.rejects(demo.startTeam({ issueId: "demo-i209", instruction: "Again", requestKey: "k2", helpers }), { code: "run_active" });
  wait();
  assert.equal((await demo.getTeam(id)).state, "plan");
  assert.equal((await demo.listNews({ unread: true })).items[0].teamId, id);
  await demo.approveTeam(id, "My plan");
  wait(DEMO_RUN_MS * 0.8);
  assert.deepEqual(turnsOf(await demo.getTeam(id)).map((t) => [t.part, t.state]), [["planner", "done"], ["coder", "done"], ["tester", "working"]]);
  wait();
  const fixing = await demo.getTeam(id);
  assert.deepEqual([fixing.plan, fixing.because, fixing.rounds, fixing.tasks[1].check?.state], ["My plan", "check", 1, "failed"]);
  wait();
  assert.equal((await demo.getTeam(id)).role, "reviewer");
  wait();
  const done = await demo.getTeam(id);
  assert.deepEqual([done.state, done.why, done.change?.state], ["done", "ready", "staged"]);
  assert.equal((await demo.listRuns({})).waiting?.filter((r) => r.team === id).length, 1);
  await assert.rejects(demo.deleteTeam(id), { code: "run_active" });
  await demo.confirmRun(done.change!.runId, "sha");
  assert.equal((await demo.getTeam(id)).why, "pushed");
  await demo.deleteTeam(id);
  await assert.rejects(demo.getTeam(id), { code: "not_found" });
  assert.ok(!(await demo.listRuns({})).items.some((r) => r.team === id));
});

test("the demo has a team in every state that waits for the user, and each can go on or stop", async () => {
  const { demo, wait } = world();
  const teams = await demo.listTeams();
  assert.deepEqual(teams.map((t) => [t.id, t.state]), [["demo-team-plan", "plan"], ["demo-team-stuck", "paused"], ["demo-team-open", "done"]]);
  const open = await demo.getTeam("demo-team-open");
  assert.deepEqual([open.why, open.rounds, resultOf(open).verdict?.points.length], ["open", 2, 1]);
  assert.equal((await demo.retryTeam("demo-team-stuck")).state, "working");
  wait();
  assert.equal((await demo.getTeam("demo-team-stuck")).because, "check");
  assert.deepEqual([(await demo.stopTeam("demo-team-stuck")).why, (await demo.stopTeam("demo-team-plan")).state], ["user", "stopped"]);
});

test("two AIs can be compared at once, and another try can be by any of them", async () => {
  const { demo, wait } = world();
  const ready = await demo.getRun("demo-run-4");
  assert.deepEqual([canCompare(ready), ready.agent, ready.other?.id, ready.other?.agent], [true, "codex", "demo-run-3", undefined]);
  const second = await demo.startRun("demo-a", "Again", "k", { another: true, agent: "gemini" });
  assert.equal(second.agent, "gemini");
  wait();
  assert.match((await demo.getRun(second.id)).report?.summary ?? "", /Gemini/);
  assert.equal((await demo.getRun("demo-run-2")).other?.agent, "gemini");
});

test("two tries, follow-ups and answers behave like the real ones", async () => {
  const { demo, wait } = world();
  const second = await demo.startRun("demo-a", "Again", "k", { another: true });
  assert.equal((await demo.getRun("demo-run-2")).state, "aside");
  wait();
  assert.equal(canCompare(await demo.getRun(second.id)), true);
  assert.deepEqual([(await demo.keepRun("demo-run-2")).state, (await demo.getRun(second.id)).state], ["staged", "aside"]);
  await demo.discardRun(second.id);

  const more = await demo.startRun("demo-a", "Also a test", "k2", { follows: "demo-run-2" });
  assert.equal(more.replaces, "demo-run-2");
  await demo.discardRun(more.id);
  assert.equal((await demo.getRun("demo-run-2")).state, "staged");

  await demo.startRun("demo-a", SECOND_OPINION, "k3", { mode: "ask", follows: "demo-run-2" });
  wait();
  assert.match((await demo.getRun("demo-run-2")).question?.answer ?? "", /Fix one thing/);
  const text = await demo.startRun("demo-i220", writeInstruction(await demo.getPullDraft("demo-i220")), "k4", { mode: "ask", onIssue: true });
  wait();
  assert.match(writtenText(await demo.getRun(text.id))?.title ?? "", /Export button/);
});

test("what a maintainer does stays until the demo starts over", async () => {
  const { demo } = world();
  await demo.changeLabels(notes, 220, { add: ["docs"], remove: ["bug"] });
  await demo.setPerson(notes, 220, "assignees", "hubot", true);
  await demo.answerIssue("demo-i220", "Thanks");
  const issue = await demo.getIssue("demo-i220");
  assert.deepEqual([issue.labels.map((l) => l.name), issue.assignees, issue.comments.at(-1)?.body], [["docs", "good first issue"], ["hubot"], "Thanks"]);
  issue.title = "changed by a screen";
  assert.notEqual((await demo.getIssue("demo-i220")).title, issue.title);
  assert.equal((await world().demo.getIssue("demo-i220")).assignees.length, 0);
  await assert.rejects(demo.addProject({ owner: "someone", repo: "else" }), /Sign in to add/);
});
