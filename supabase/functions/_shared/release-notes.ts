// Release notes for the people who look after a project: what was merged since the latest
// release, sorted by what the titles and labels say. Read from GitHub, and never posted there.
import type { GitHubRest } from "../../../packages/github/src/index.ts";
import type { MergedPull, ReleaseBase } from "../../../packages/github/src/changes.ts";
import { ApiError } from "./errors.ts";
import { checked, type ProjectRef } from "./projects.ts";

export interface ReleaseNotes extends ProjectRef {
  /** Missing when the project has no release. Then it is about the last 30 days. */
  release?: { tag: string; url: string };
  since: string;
  /** How many were merged. The groups have at most 100 of them. */
  total: number;
  /** Only those with something in them. */
  groups: { title: string; pulls: { number: number; title: string; url: string; author: string }[] }[];
  /** Without bots. */
  thanks: string[];
  /** All of it, ready to paste into a release. Empty when nothing was merged. */
  markdown: string;
}

export interface NotesDeps {
  github: () => Promise<Pick<GitHubRest, "getReleaseBase" | "listMerged">>;
  now?: () => number;
}

const DAYS = 30;
const GROUPS = ["New", "Fixed", "Docs", "Dependencies and upkeep", "Other"] as const;
type Group = (typeof GROUPS)[number];

const TYPES: Record<string, Group> = {
  feat: "New", feature: "New",
  fix: "Fixed", bugfix: "Fixed", hotfix: "Fixed",
  docs: "Docs", doc: "Docs",
  deps: "Dependencies and upkeep", chore: "Dependencies and upkeep", build: "Dependencies and upkeep", ci: "Dependencies and upkeep",
  test: "Dependencies and upkeep", tests: "Dependencies and upkeep", refactor: "Dependencies and upkeep", style: "Dependencies and upkeep",
};
/** The first group that has one of the labels wins. */
const LABELS: [Group, string[]][] = [
  ["Dependencies and upkeep", ["dependencies", "dependency", "deps"]],
  ["Fixed", ["bug", "bugfix", "fix", "regression"]],
  ["New", ["enhancement", "feature", "new feature", "feat"]],
  ["Docs", ["documentation", "docs"]],
  ["Dependencies and upkeep", ["chore", "maintenance", "ci", "build", "refactor", "refactoring", "tests"]],
];

/** "fix(app)!: words", as many projects begin their titles. */
const PREFIX = /^([a-z]+)(?:\(([^()]*)\))?!?:\s*(?=\S)/i;

/** What a title begins with says it most clearly. Then the labels, also ones like "type: bug" and "kind/bug". */
export function groupOf({ title, labels }: Pick<MergedPull, "title" | "labels">): Group {
  const [, type, scope] = PREFIX.exec(title) ?? [];
  if (type && /^deps(-|$)/i.test(scope ?? "")) return "Dependencies and upkeep";
  const said = type && Object.hasOwn(TYPES, type.toLowerCase()) ? TYPES[type.toLowerCase()] : undefined;
  if (said) return said;
  const names = labels.map((l) => l.toLowerCase().split(/[:/]/).at(-1)!.trim());
  return LABELS.find(([, known]) => names.some((n) => known.includes(n)))?.[0] ?? "Other";
}

/** Anyone can choose a title, so in Markdown it must stay plain words: no links, pictures, HTML or mentions. */
export const plain = (title: string): string =>
  title
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ")
    .trim()
    .replace(/[\\`*_{}[\]<>#|~&$]/g, "\\$&")
    // GitHub makes links of bare addresses too.
    .replace(/:(?=\/\/)/g, "\\:")
    .replace(/\bwww\./gi, (www) => `${www.slice(0, -1)}\\.`)
    .replace(/@/g, "@\u200b");

/** The search can only compare times. The commit's is right even when the release was published later. */
export function sinceOf(release: ReleaseBase["release"], now: number): string {
  const times = [release?.publishedAt, release?.commit?.date].map((t) => Date.parse(t ?? "")).filter((t) => !Number.isNaN(t));
  const at = times.length > 0 ? Math.min(...times) : now - DAYS * 86_400_000;
  return new Date(at).toISOString().replace(/\.\d+Z$/, "Z");
}

function toMarkdown({ owner, repo, release, since, total, groups, thanks }: Omit<ReleaseNotes, "markdown">): string {
  const shown = groups.reduce((sum, g) => sum + g.pulls.length, 0);
  if (shown === 0) return "";
  return [
    `## What's new since ${release ? plain(release.tag) : since.slice(0, 10)}`,
    ...groups.map((g) => [`### ${g.title}`, "", ...g.pulls.map((p) => `- ${plain(p.title)} ([#${p.number}](https://github.com/${owner}/${repo}/pull/${p.number}))`)].join("\n")),
    ...(total > shown ? [`And ${total - shown} more.`] : []),
    ...(thanks.length > 0 ? [`Thanks to ${thanks.map((login) => `@${login}`).join(", ")}.`] : []),
  ].join("\n\n");
}

export async function getReleaseNotes(deps: NotesDeps, project: ProjectRef): Promise<ReleaseNotes> {
  const asked = checked(project);
  const github = await deps.github();
  const base = await github.getReleaseBase(asked.owner, asked.repo);
  if (!base || base.isPrivate) throw new ApiError("not_found", `There is no public project called ${asked.owner}/${asked.repo} on GitHub.`);
  // The search only knows a project by its name of today.
  const { owner, repo, branch, release } = base;
  const since = sinceOf(release, (deps.now ?? Date.now)());
  const found = branch ? await github.listMerged(owner, repo, branch, since) : { total: 0, pulls: [] };
  // The release was made from this one's commit, so it is in there already.
  const pulls = found.pulls.filter((p) => !p.sha || p.sha !== release?.commit?.sha).sort((a, b) => b.mergedAt.localeCompare(a.mergedAt));
  const notes = {
    owner,
    repo,
    ...(release ? { release: { tag: release.tag, url: release.url } } : {}),
    since,
    total: found.total - (found.pulls.length - pulls.length),
    groups: GROUPS.map((title) => ({
      title,
      pulls: pulls.filter((p) => groupOf(p) === title).map(({ number, title, url, author }) => ({ number, title, url, author })),
    })).filter((g) => g.pulls.length > 0),
    thanks: [...new Set(pulls.filter((p) => !p.isBot && p.author !== "ghost").map((p) => p.author))].sort((a, b) => a.localeCompare(b)),
  };
  return { ...notes, markdown: toMarkdown(notes) };
}
