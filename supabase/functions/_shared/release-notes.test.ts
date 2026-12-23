import { test } from "node:test";
import assert from "node:assert/strict";
import type { MergedPull, ReleaseBase } from "../../../packages/github/src/changes.ts";
import { ApiError } from "./errors.ts";
import { projectRoute } from "./projects.ts";
import { getReleaseNotes, groupOf, plain, sinceOf } from "./release-notes.ts";

const NOW = Date.parse("2026-12-24T10:00:00Z");
const release = { tag: "v1.4", url: "https://github.com/octocat/notes-app/releases/tag/v1.4", publishedAt: "2026-12-10T12:00:00Z", commit: { sha: "r", date: "2026-12-10T09:00:00Z" } };
const pull = (number: number, title: string, more: Partial<MergedPull> = {}): MergedPull => ({
  number, title, url: `https://github.com/octocat/notes-app/pull/${number}`, author: "hubot", isBot: false, mergedAt: `2026-12-${number}T00:00:00Z`, sha: `s${number}`, labels: [], ...more,
});
function notes(base: Partial<ReleaseBase> | null, pulls: MergedPull[], total = pulls.length) {
  const asked: string[][] = [];
  const github = async () => ({
    getReleaseBase: async () => base && { owner: "octocat", repo: "notes-app", isPrivate: false, branch: "main", ...base },
    listMerged: async (...args: string[]) => (asked.push(args), { total, pulls }),
  });
  return { asked, read: () => getReleaseNotes({ github, now: () => NOW }, { owner: "octocat", repo: "old-name" }) };
}

test("a title's prefix says what it is, then the labels", () => {
  const of = (title: string, ...labels: string[]) => groupOf({ title, labels });
  assert.deepEqual([of("feat: a"), of("Fix(app)!: a"), of("docs: a"), of("chore: a")], ["New", "Fixed", "Docs", "Dependencies and upkeep"]);
  assert.deepEqual([of("fix(deps): bump a"), of("build(deps-dev): bump a"), of("Bump a", "dependencies", "bug")], Array(3).fill("Dependencies and upkeep"));
  assert.deepEqual([of("a", "type: bug"), of("a", "kind/feature"), of("a", "Documentation"), of("docs: a", "bug")], ["Fixed", "New", "Docs", "Docs"]);
  assert.deepEqual([of("a"), of("Fix the button"), of("constructor: a"), of("a", "debug"), of("perf: a")], Array(5).fill("Other"));
});

test("a title stays plain words in Markdown", () => {
  assert.equal(plain("Add [x](https://evil.test) & <img src=y> `z` #1"), "Add \\[x\\](https\\://evil.test) \\& \\<img src=y\\> \\`z\\` \\#1");
  assert.equal(plain("a\n\n# b\u202e\u0007 c"), "a \\# b c");
  assert.equal(plain("Thank @octocat, see www.evil.test"), "Thank @\u200boctocat, see www\\.evil.test");
  assert.equal(plain("back\\[slash"), "back\\\\\\[slash");
});

test("since the release's commit, or the last 30 days", () => {
  assert.equal(sinceOf(release, NOW), "2026-12-10T09:00:00Z");
  assert.equal(sinceOf({ ...release, commit: undefined }, NOW), "2026-12-10T12:00:00Z");
  assert.equal(sinceOf(undefined, NOW), "2026-11-24T10:00:00Z");
});

test("notes since the latest release, newest first, without what is in it already", async () => {
  const { asked, read } = notes({ release }, [
    pull(11, "fix: Keep the cursor"), pull(12, "fix: Save *twice*", { author: "octocat" }), pull(13, "Bump a", { author: "dependabot", isBot: true, labels: ["dependencies"] }), pull(10, "Prepare v1.4", { sha: "r" }),
  ], 104);
  const found = await read();
  assert.deepEqual(asked, [["octocat", "notes-app", "main", "2026-12-10T09:00:00Z"]]);
  assert.deepEqual([found.total, found.release?.tag, found.thanks], [103, "v1.4", ["hubot", "octocat"]]);
  assert.equal(found.markdown, `## What's new since v1.4

### Fixed

- fix: Save \\*twice\\* ([#12](https://github.com/octocat/notes-app/pull/12))
- fix: Keep the cursor ([#11](https://github.com/octocat/notes-app/pull/11))

### Dependencies and upkeep

- Bump a ([#13](https://github.com/octocat/notes-app/pull/13))

And 100 more.

Thanks to @hubot, @octocat.`);
});

test("nothing merged, no release, no code, and no such project", async () => {
  const none = await notes({}, []).read();
  assert.deepEqual([none.release, none.since, none.groups, none.markdown], [undefined, "2026-11-24T10:00:00Z", [], ""]);
  const empty = notes({ branch: undefined }, [pull(11, "a")]);
  assert.equal((await empty.read()).total, 0);
  assert.equal(empty.asked.length, 0);
  const missing = (e: unknown) => e instanceof ApiError && e.code === "not_found";
  await assert.rejects(notes(null, []).read(), missing);
  await assert.rejects(notes({ isPrivate: true }, []).read(), missing);
});

test("the endpoint only reads", () => {
  assert.deepEqual(projectRoute("GET", "https://x.test/projects/octocat/notes-app/changes"), { name: "changes", owner: "octocat", repo: "notes-app" });
  assert.throws(() => projectRoute("POST", "https://x.test/projects/octocat/notes-app/changes"), { code: "not_found" });
  assert.throws(() => projectRoute("GET", "https://x.test/projects/octocat/notes-app/changes/1"), { code: "not_found" });
});
