import assert from "node:assert/strict";
import { test } from "node:test";
import { Asking, changesNothing, isFresh, Known, parsePending, pendingId, Recent, toOffer } from "./known.ts";
import type { IssueView, PrDetail, RunView } from "./types.ts";

test("a page read seconds ago is not read again, unless something changed since it was asked for", () => {
  assert.equal(isFresh(undefined, 0, 1000), false);
  assert.equal(isFresh(1000, 0, 2000), true);
  assert.equal(isFresh(1000, 0, 60_000), false);
  assert.equal(isFresh(1000, 1500, 2000), false);
  // The phone's clock was set back.
  assert.equal(isFresh(1000, 0, 500), false);
});

test("opening a page or asking for news is not a change, and everything else is", () => {
  for (const path of ["/prs/refresh", "/projects/octocat/notes-app/pulls/12", "/projects/octocat/notes-app/issues/3", "/projects/octocat/notes-app/tickets/WEB-3", "/me/push-token"]) assert.ok(changesNothing(path), path);
  for (const path of ["/prs/x/runs", "/runs/x/confirm", "/projects/octocat/notes-app", "/projects/octocat/notes-app/labels/12", "/projects/octocat/notes-app/jira/me", "/issues/x/close", "/me"]) assert.ok(!changesNothing(path), path);
});

test("a stand-in id names one pull request, and a real id is never taken for one", () => {
  const project = { owner: "octo-cat", repo: "notes.app_2" };
  assert.deepEqual(parsePending(pendingId(project, 12)), { ...project, number: 12 });
  for (const id of ["0b9a8c1e-1111-4222-8333-444455556666", "a~b", "a~b~0x1", "a~../b~1", "a~b~1~2", ""]) assert.equal(parsePending(id), null, id);
});

test("projects the user works on are offered first, each once, and none that is there already", () => {
  const p = (name: string) => ({ owner: name.split("/")[0], repo: name.split("/")[1] });
  const offers = toOffer(["hubot/notes-app", "Hubot/Notes-App", "hubot/tools"].map(p), ["octocat/site", "hubot/tools", "octocat/old"].map(p), [p("octocat/OLD")]);
  assert.deepEqual(offers.map((o) => [`${o.project.owner}/${o.project.repo}`, o.contributes]), [["hubot/notes-app", true], ["hubot/tools", true], ["octocat/site", false]]);
});

test("the last few are kept, and reading one again counts as new", () => {
  const recent = new Recent<number>(2);
  recent.set("a", 1, 0);
  recent.set("b", 2, 0);
  recent.set("a", 3, 1);
  recent.set("c", 4, 2);
  assert.deepEqual([recent.get("a")?.value, recent.get("b"), recent.get("c")?.at], [3, undefined, 2]);
});

test("who asks for the same thing meanwhile gets the same answer, unless something changed", async () => {
  const asking = new Asking<number>();
  let sent = 0;
  const answers: ((n: number) => void)[] = [];
  const read = () => new Promise<number>((resolve) => (sent++, answers.push(resolve)));
  const first = asking.ask("a", 0, read, 10);
  assert.equal(asking.ask("a", 9, read, 11), first);
  void asking.ask("b", 0, read, 11);
  // Written since it was sent.
  const second = asking.ask("a", 10, read, 12);
  assert.equal(sent, 3);
  answers[0](1);
  assert.deepEqual(await first, { value: 1, at: 10 });
  // The end of the older one leaves the newer one to join.
  assert.equal(asking.ask("a", 11, read, 13), second);
  answers[2](2);
  assert.deepEqual(await second, { value: 2, at: 12 });
  void asking.ask("a", 0, read, 14);
  assert.equal(sent, 4);
  // One that failed is not kept.
  await assert.rejects(asking.ask("c", 0, () => Promise.reject(new Error("no")), 15));
  assert.equal((await asking.ask("c", 0, async () => 3, 16)).value, 3);
});

test("a page opened from a project keeps its title under the real id, until it is gone", () => {
  const known = new Known("u");
  const pending = pendingId({ owner: "octocat", repo: "notes-app" }, 7);
  known.glimpses.set(pending, { owner: "octocat", repo: "notes-app", number: 7, title: "Dark mode" }, 0);
  known.found(pending, "real");
  assert.equal(known.ids.get(pending), "real");
  assert.equal(known.glimpses.get("real")?.value.title, "Dark mode");
  known.lose("real");
  assert.equal(known.ids.get(pending), undefined);
});

test("after a push, the pull request knows it before it is read again", () => {
  const known = new Known("u");
  const run = (id: string, state: RunView["state"]): RunView => ({ id, prId: "pr", state }) as RunView;
  known.sawPull({ id: "pr", title: "Dark mode", latestRun: run("change", "staged"), latestQuestion: run("question", "running") } as PrDetail, 5);
  known.sawRun(run("change", "confirmed"));
  known.sawRun(run("question", "answered"));
  // An older run is not the last one.
  known.sawRun(run("older", "failed"));
  // Nothing is kept for a page that was never read.
  known.sawRun({ ...run("change", "failed"), prId: "other" });
  const seen = known.prs.get("pr")!;
  assert.deepEqual([seen.value.latestRun?.state, seen.value.latestQuestion?.state, seen.value.title, seen.at], ["confirmed", "answered", "Dark mode", 5]);
  assert.equal(known.prs.get("other"), undefined);
});

test("an issue knows its runs too, a new one takes the last one's place, and a late answer changes nothing", () => {
  const known = new Known("u");
  const run = (id: string, state: RunView["state"], hour: number, more: Partial<RunView> = {}): RunView => ({ id, prId: "i", mode: "change", state, instruction: "", createdAt: `2027-01-01T0${hour}:00:00Z`, ...more });
  let told = 0;
  const stop = known.watchRuns(() => told++);
  known.issues.set("i", { id: "i", latestRun: run("a", "failed", 1) } as IssueView, 5);
  const last = () => [known.issues.get("i")?.value.latestRun, known.issues.get("i")?.value.latestQuestion].map((r) => r && `${r.id} ${r.state}`);
  known.sawRun(run("b", "queued", 2), 10);
  known.sawRun(run("q", "running", 2, { mode: "ask" }), 10);
  assert.deepEqual(last(), ["b queued", "q running"]);
  known.sawRun(run("b", "discarded", 2), 30);
  // Asked for before it was discarded.
  known.sawRun(run("b", "staged", 2), 20);
  // One that ended may have been followed by the change it replaced, so the server says which is the last.
  known.sawRun(run("c", "discarded", 3), 40);
  assert.deepEqual(last(), ["b discarded", "q running"]);
  assert.equal(told, 4);
  known.sawRun(run("c", "discarded", 3), 50);
  stop();
  known.sawRun(run("d", "queued", 4), 60);
  assert.equal(told, 4);
});
