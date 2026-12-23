// Release notes in the demo. All made up.
import type { ReleaseNotes } from "./types.ts";

const HOME = "https://github.com/prpocket/prpocket";
const DAY = 86_400_000;

const MERGED: Record<string, [string, [number, string, string][]][]> = {
  "notes-app": [
    ["New", [[212, "feat: Search inside a notebook", "hubot"], [207, "Pin a note to the top", "octocat"]]],
    ["Fixed", [[211, "fix: Keep the cursor in place after saving", "monalisa"], [204, "fix: Dates in the list follow the phone's language", "hubot"]]],
    ["Docs", [[206, "docs: How to run the tests on Windows", "monalisa"]]],
    ["Dependencies and upkeep", [[210, "Bump the editor from 3.1 to 3.2", "dependabot"]]],
  ],
  "ui-kit": [["Other", [[31, "Rounder corners for cards", "octocat"]]]],
};

export function demoNotes(owner: string, repo: string, now: number): ReleaseNotes {
  const release = repo === "notes-app" ? { tag: "v1.4", url: HOME } : undefined;
  const groups = (MERGED[repo] ?? []).map(([title, pulls]) => ({ title, pulls: pulls.map(([number, title, author]) => ({ number, title, url: HOME, author })) }));
  const all = groups.flatMap((g) => g.pulls);
  const thanks = [...new Set(all.map((p) => p.author))].filter((login) => login !== "dependabot").sort();
  const since = new Date(now - (release ? 12 : 30) * DAY).toISOString();
  const parts = [
    `## What's new since ${release?.tag ?? since.slice(0, 10)}`,
    ...groups.map((g) => `### ${g.title}\n\n${g.pulls.map((p) => `- ${p.title} (#${p.number})`).join("\n")}`),
    `Thanks to ${thanks.map((login) => `@${login}`).join(", ")}.`,
  ];
  return { owner, repo, ...(release ? { release } : {}), since, total: all.length, groups, thanks, markdown: all.length > 0 ? parts.join("\n\n") : "" };
}
