// The text of a pull request that is about to be opened. The user finishes it in the app and opens the pull request on GitHub.
import type { RunReport } from "../../../packages/agents/src/report.ts";
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import type { User } from "./inbox.ts";
import { type IssueDeps, storedWork } from "./issues.ts";
import { parseRef } from "./jira.ts";
import { viewOf } from "./runs.ts";

export interface PullDraft {
  title: string;
  body: string;
  /** Whether `body` is the project's own template. */
  template: boolean;
  /** GitHub's page for opening it, without the text. */
  url: string;
}

const MAX_TEMPLATE = 5_000;
/** "Fixes #", "Closes: #(issue number)", where the project leaves room for the number. */
const PLACE = /\b((?:fix(?:es)?|close[sd]?|resolve[sd]?)\s*:?\s+)#(?!\d)(?:\([^)\n]*\)|<[^>\n]*>|\w+)?/i;

/** With the issue filled in where the template has room for it, or at the end. */
export function fillTemplate(template: string, reference: string): string {
  const text = template.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  // Notes to the author are hidden on GitHub, so a number there would link nothing.
  const visible = text.replace(/<!--[\s\S]*?(-->|$)/g, (note) => " ".repeat(note.length));
  const place = /#\d+$/.test(reference) ? PLACE.exec(visible) : null;
  if (!place) return `${text}\n\n${reference}`;
  return `${text.slice(0, place.index)}${place[1]}${/#\d+$/.exec(reference)![0]}${text.slice(place.index + place[0].length)}`;
}

/** For a project without a template: what Claude reported, as a start. */
export function describe(report: RunReport | undefined, reference: string): string {
  const done = report?.items.filter((i) => i.status === "done").map((i) => `- ${i.text}`) ?? [];
  const tests = report?.tests?.result === "passed" && `Tests pass${report.tests.note ? `: ${report.tests.note}` : ""}`;
  return [report?.summary, done.length > 1 && done.join("\n"), tests, reference].filter(Boolean).join("\n\n");
}

export async function draftPull(deps: Pick<IssueDeps, "store" | "runs"> & { github: () => Promise<Pick<GitHubRest, "getDefaultBranch" | "findGuides" | "getFile">> }, user: User, id: string): Promise<PullDraft> {
  const row = await storedWork(deps.store, user.id, id);
  const { owner, repo, branch } = row;
  if (!branch) throw new ApiError("invalid_request", "There is nothing to open a pull request with yet.");
  const github = await deps.github();
  const readTemplate = async () => {
    const { template } = await github.findGuides(owner, repo);
    return template && (await github.getFile(template.owner, template.repo, template.path));
  };
  const [base, template, run] = await Promise.all([
    github.getDefaultBranch(owner, repo),
    readTemplate().catch((error: unknown) => {
      if (error instanceof GitHubError && (error.rateLimited || error.status === 401)) throw error;
      return null;
    }),
    deps.runs.latestFor(user.id, id, "change"),
  ]);
  const key = row.ticket ? parseRef(row.ticket).key : null;
  const reference = key ? row.url : `Fixes #${row.number}`;
  return {
    title: key ? `${key}: ${row.title}` : row.title,
    body: template?.trim() ? fillTemplate(template.slice(0, MAX_TEMPLATE), reference) : describe(run?.state === "confirmed" ? viewOf(run).report : undefined, reference),
    template: Boolean(template?.trim()),
    url: `https://github.com/${owner}/${repo}/compare/${encodeURIComponent(base)}...${branch.owner}:${encodeURIComponent(branch.branch)}`,
  };
}
