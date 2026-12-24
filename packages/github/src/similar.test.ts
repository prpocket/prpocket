import assert from "node:assert/strict";
import { test } from "node:test";

import { GitHubRest } from "./index.ts";
import { similarSearch, tellingWords, toSimilar } from "./similar.ts";

const issue = (number: number, title: string, more: object = {}) => ({
  number, title, url: `u${number}`, state: "OPEN", stateReason: null, createdAt: "2026-12-01T00:00:00Z", closedAt: null, repository: { nameWithOwner: "octocat/notes-app", isPrivate: false }, ...more,
});
const at = { owner: "octocat", repo: "notes-app", number: 12 };

test("telling words leave out fillers, short words, numbers, the project's name, code blocks and repeats", () => {
  assert.deepEqual(tellingWords("The Export button does nothing in 2026 on Notes", ["octocat", "notes-app"]), ["export", "button", "nothing"]);
  assert.deepEqual(tellingWords("Crash and crashes ```js\nconst broken = 1```"), ["crash"]);
  assert.deepEqual(tellingWords("Title that never ends ```code"), ["title", "never", "ends"]);
  assert.deepEqual(tellingWords("Sync editor toolbar keyboard selection highlighting"), ["editor", "toolbar", "keyboard", "selection", "highlighting"]);
  assert.deepEqual(tellingWords("फ़ोन पर डार्क मोड"), ["फ़ोन", "डार्क", "मोड"].map((word) => word.toLowerCase()));
});

test("a title can't add anything to the search", () => {
  const words = tellingWords('Export" OR repo:hubot/secret) is:pr (button\\');
  assert.ok(words.every((word) => /^[a-z]+$/.test(word)));
  assert.equal(similarSearch("octocat", "notes-app", ["dark", "mode"]), 'repo:octocat/notes-app is:issue in:title ("dark" OR "mode")');
});

test("keeps the three most alike, without the issue itself, other projects and private ones", () => {
  const nodes = [
    issue(12, "Export button does nothing"),
    issue(3, "Exporting: the button does nothing"),
    issue(4, "Export button does nothing on phones", { state: "CLOSED", stateReason: "COMPLETED", closedAt: "2026-12-05T00:00:00Z" }),
    issue(5, "Export button is grey"),
    issue(6, "Nothing happens on export with the button", { state: "CLOSED", stateReason: "NOT_PLANNED", closedAt: "2026-12-06T00:00:00Z" }),
    issue(2, "Nothing on the phone after the export button"),
    issue(7, "Export button does nothing", { repository: { nameWithOwner: "hubot/other", isPrivate: false } }),
    issue(8, "Export button does nothing", { repository: { nameWithOwner: "octocat/notes-app", isPrivate: true } }),
    null,
  ];
  const found = toSimilar({ nodes }, at, ["export", "button", "nothing", "phones"]);
  assert.deepEqual(found.map((i) => [i.number, i.state, i.at.slice(0, 10)]), [[4, "done", "2026-12-05"], [2, "open", "2026-12-01"], [6, "closed", "2026-12-06"]]);
  assert.deepEqual(toSimilar({ nodes: [issue(3, "Dark mode")] }, at, ["dark", "mode", "editor"]), []);
});

test("searches once, and not at all for a title that says too little", async () => {
  const sent: string[] = [];
  const fetcher = async (_: unknown, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).variables.search);
    return new Response(JSON.stringify({ data: { search: { nodes: [issue(3, "Dark mode is broken")] } } }));
  };
  const github = new GitHubRest({ token: "t", retryDelayMs: 0, fetch: fetcher as unknown as typeof fetch });
  assert.deepEqual((await github.findSimilar("octocat", "notes-app", 12, "Dark mode")).map((i) => i.number), [3]);
  assert.deepEqual(await github.findSimilar("octocat", "notes-app", 12, "It does not work"), []);
  assert.deepEqual(sent, ['repo:octocat/notes-app is:issue in:title ("dark" OR "mode")']);
});
