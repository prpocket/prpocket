import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, httpPrSource } from "./http.ts";
import { explain, lacksAccess, peopleToOffer, personQuestion, runNames, startQuestion, stateQuestion } from "./manage.ts";

const item = { owner: "octocat", repo: "notes-app", number: 12 };

test("a missing access is only known for the user's own repository", () => {
  const setup = { ready: false, checks: [{ id: "app-access", status: "missing" as const, message: "" }] };
  const home = { owner: "Octocat", repo: "notes-app" };
  assert.equal(lacksAccess({ ...item, home, setup }), true);
  assert.equal(lacksAccess({ ...item, home, setup: { ready: true, checks: [] } }), false);
  // About the user's fork, and nothing about the project itself.
  assert.equal(lacksAccess({ ...item, home: { owner: "hubot", repo: "notes-app" }, setup }), false);
  assert.equal(lacksAccess({ ...item, setup }), false);
});

test("every question names the number and the project", () => {
  const all = [
    ...(["assignees", "reviewers"] as const).flatMap((which) => [true, false].flatMap((on) => ["hubot", "octocat"].map((login) => personQuestion(which, login, on, item, "Octocat")))),
    stateQuestion("pull", "closed", "", item, false), stateQuestion("pull", "closed", "Thank you", item, false), stateQuestion("issue", "open", "", item, false),
    startQuestion({ runs: [{ id: 1, name: "CI", url: "" }], author: "hubot", headSha: "abcdef0123" }, item),
  ];
  for (const { title, message } of all) {
    assert.match(title, /#12/);
    assert.match(message, /octocat\/notes-app/);
  }
  assert.equal(all[1].title, "Assign yourself to #12?");
  assert.match(all[8].title, /without merging/);
  assert.match(all[11].message, /hubot's code, at commit abcdef0,/);
});

test("nobody is asked to be kind to themselves", () => {
  assert.match(stateQuestion("pull", "closed", "", item, false).message, /help the person who opened it/);
  assert.equal(stateQuestion("pull", "closed", "", item, true).message, "Everyone can see this in octocat/notes-app. You can reopen it.");
});

test("people are offered once, and not when they are on the list", () => {
  assert.deepEqual(peopleToOffer([{ login: "hubot" }], [{ login: "Hubot" }, { login: "monalisa" }, { login: "octocat" }], ["OctoCat"]).map((p) => p.login), ["hubot", "monalisa"]);
});

test("runs with the same name are counted", () => {
  assert.equal(runNames([{ name: "Lint" }, { name: "Test" }, { name: "Test" }]), "Lint, Test ×2");
});

test("only a write that got no answer may have worked", () => {
  const lost = new ApiError("network", 0, "No connection.");
  assert.equal(explain(lost, false), "No connection.");
  assert.match(explain(lost, true), /look on GitHub before you try again/);
  assert.match(explain(new ApiError("not_found", 404, "no such endpoint"), false), /on GitHub/);
});

test("requests follow the API, and an odd answer is an error", async () => {
  const sent: [string, string, unknown][] = [];
  let answer: unknown = { people: [] };
  const source = httpPrSource({
    supabaseUrl: "https://x.test",
    getToken: async () => "t",
    fetch: (async (url: string, init: RequestInit) => (sent.push([init.method!, url.replace("https://x.test/functions/v1/projects/octocat/notes-app", ""), init.body && JSON.parse(String(init.body))]), new Response(JSON.stringify(answer)))) as unknown as typeof fetch,
  });
  await source.findPeople(item, "mona & co");
  await source.setPerson(item, 12, "reviewers", "hubot", false);
  answer = { state: "closed" };
  await source.setState(item, 12, "closed", "Thanks");
  await assert.rejects(source.setState(item, 12, "open"), ApiError);
  answer = { started: 1 };
  await source.startWaiting(item, 12, "abc", [7]);
  await assert.rejects(source.getWaiting(item, 12), ApiError);
  assert.deepEqual(sent.slice(0, 5), [
    ["GET", "/people?q=mona%20%26%20co", undefined],
    ["POST", "/reviewers/12", { login: "hubot", on: false }],
    ["POST", "/state/12", { state: "closed", body: "Thanks" }],
    ["POST", "/state/12", { state: "open" }],
    ["POST", "/waiting/12", { headSha: "abc", runs: [7] }],
  ]);
});
