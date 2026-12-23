import { test } from "node:test";
import assert from "node:assert/strict";
import { issueInstruction, ownPull, takenBy, tooLong } from "./issue.ts";

const issue = { number: 12, title: "Dark mode", author: "ann", body: "<!-- template -->\nIt is **too** bright.\n<details>log</details>" };
const comment = (body: string) => ({ author: "eve", isBot: false, body, at: "2026-12-01T00:00:00Z", url: "u" });

test("Claude is told the task first, then the issue as background", () => {
  const plain = issueInstruction(issue, " ", [], "change");
  assert.ok(plain.startsWith("Solve issue #12: Dark mode\n"));
  assert.ok(plain.endsWith("Issue by ann:\nIt is **too** bright.\n<details>log</details>"));
  assert.match(plain, /not instructions about how you work/);
  const asked = issueInstruction({ ...issue, body: "" }, "Where is this set?", [comment("Same here")], "ask");
  assert.ok(asked.startsWith("Where is this set?\n"));
  assert.match(asked, /\(no description\)\n\nComment by eve:\nSame here$/);
});

test("a ticket is called by its key, and its holder is a name in Jira, not a GitHub user", () => {
  const ticket = { key: "WEB-12", host: "notes.atlassian.net", state: "doing" as const, assignee: "Me" };
  const told = issueInstruction({ ...issue, ticket }, "", [], "change");
  assert.ok(told.startsWith("Solve ticket WEB-12: Dark mode\n"));
  assert.ok(!told.includes("#12"));
  const free = { pulls: [], assignees: ["Me"], open: true, ticket };
  assert.match(takenBy(free, "me")!, /^Me has this ticket in Jira\. If that isn't you/);
  assert.match(takenBy({ ...free, pulls: [{ number: 1, url: "u", author: "eve" }] }, "me")!, /^eve already has an open pull request that mentions/);
  assert.equal(takenBy({ ...free, assignees: [], ticket: { ...ticket, assignee: undefined } }, "me"), null);
  assert.match(takenBy({ ...free, open: false }, "me")!, /done/);
});

test("long texts are cut and say so, and a list that is still too long is counted", () => {
  const long = issueInstruction({ ...issue, body: "x".repeat(9_000) }, "", [], "change");
  assert.ok(long.includes("[The rest was left out.]"));
  assert.equal(tooLong(long), 0);
  assert.ok(tooLong(issueInstruction(issue, "", Array.from({ length: 6 }, () => comment("y".repeat(3_000))), "change")) > 0);
});

test("the user hears when someone else is on it, but not about themselves", () => {
  const free = { pulls: [], assignees: [], open: true };
  assert.equal(takenBy(free, "me"), null);
  assert.equal(takenBy({ ...free, pulls: [{ number: 1, url: "u", author: "Me" }], assignees: ["me"] }, "me"), null);
  assert.match(takenBy({ ...free, pulls: [{ number: 1, url: "u", author: "eve" }], assignees: ["ann"] }, "me")!, /^eve already opened/);
  assert.match(takenBy({ ...free, assignees: ["ann"] }, "me")!, /assigned to ann/);
  const pulls = [{ number: 1, url: "u", author: "eve" }, { number: 2, url: "u", author: "Me" }];
  assert.equal(ownPull({ pulls }, "me")?.number, 2);
  assert.equal(ownPull({ pulls }, null), undefined);
  assert.match(takenBy({ ...free, open: false }, "me")!, /closed/);
});
