// What a project usually expects of a pull request, checked without any AI.
// This file only reads from GitHub. The rules are in packages/github/src/checkup.ts.
import {
  aiItem,
  asksForOneCommit,
  baseItem,
  type CheckupItem,
  conversationsItem,
  descriptionItem,
  type Doc,
  issueItem,
  oneCommitCheck,
  oneCommitItem,
  testsItem,
  titleItem,
  untestedFile,
} from "../../../packages/github/src/checkup.ts";
import { type FileRef, GitHubError } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import type { InboxDeps, InboxGitHub, User } from "./inbox.ts";

export type { CheckupItem };

const ORDER = ["warn", "unknown", "ok"];

/** Undefined when it could not be read. A limit or a bad token still stops everything. */
async function attempt<T>(read: Promise<T>): Promise<T | undefined> {
  try {
    return await read;
  } catch (error) {
    if (error instanceof GitHubError && (error.rateLimited || error.status === 401)) throw error;
    console.error("checkup:", error instanceof Error ? error.message : "unknown error");
    return undefined;
  }
}

/** The guide and template. Each is null when the project has none, undefined when it could not be read. */
async function readGuides(github: InboxGitHub, owner: string, repo: string) {
  const found = await attempt(github.findGuides(owner, repo));
  const load = async (file: FileRef | null): Promise<Doc | null> => {
    const text = file && (await github.getFile(file.owner, file.repo, file.path));
    return file && text !== null ? { text, url: file.url } : null;
  };
  if (!found) return {};
  const [guide, template] = await Promise.all([attempt(load(found.guide)), attempt(load(found.template))]);
  return { guide, template };
}

export async function getCheckup(deps: InboxDeps, user: User, id: string): Promise<{ items: CheckupItem[] }> {
  const gone = new ApiError("not_found", "no such pull request");
  const row = /^[0-9a-f-]{36}$/i.test(id) ? await deps.store.getRow(user.id, id) : null;
  if (!row) throw gone;
  const { owner, repo } = row;
  const github = await deps.github();
  // Nothing else depends on it but the comparison, so the rest starts at the same time.
  const pulled = github.getPull(row).catch((error) => {
    throw error instanceof GitHubError && error.status === 404 ? gone : error;
  });
  const [pull, all, { guide, template }, talks, compared] = await Promise.all([
    pulled,
    attempt(github.listMergedPulls(owner, repo)),
    readGuides(github, owner, repo),
    attempt(github.listConversations(row)),
    pulled.then((p) => (p.baseBranch ? attempt(github.compare(owner, repo, p.baseBranch, p.headSha)) : undefined)),
  ]);
  if (!pull.open) throw gone;

  const { title, url, body = "", baseBranch = "" } = pull;
  const unknown = (itemId: string, name: string, detail: string): CheckupItem => ({ id: itemId, status: "unknown", title: name, detail, url });
  // Bots follow their own habits.
  const merged = all?.filter((m) => !m.isBot) ?? [];

  const oneCommit = async (): Promise<CheckupItem | null> => {
    const commits = compared?.commits;
    if (commits === undefined) return null;
    const asked = [guide, template].find((doc) => doc && asksForOneCommit(doc.text)) ?? null;
    // With one commit there is nothing to look up.
    const checks = commits > 1 ? await attempt(github.listChecks(owner, repo, pull.headSha)) : [];
    return oneCommitItem(commits, asked, oneCommitCheck(checks ?? []), url);
  };
  const tests = async (): Promise<CheckupItem | null> => {
    const path = compared && untestedFile(compared);
    if (!path) return null;
    const folder = await attempt(github.listFolder(owner, repo, path.slice(0, Math.max(0, path.lastIndexOf("/"))), pull.headSha));
    const item = testsItem(path, folder ?? [], `${url}/files`);
    // Claude can only be sent to work on the user's own pull requests.
    if (pull.author?.toLowerCase() !== user.login.toLowerCase()) delete item?.ask;
    return item;
  };
  const [oneCommitResult, testsResult] = await Promise.all([oneCommit(), tests()]);

  const items = [
    all ? titleItem(title, merged, url) : unknown("title", "Title", "The project's recent pull requests could not be read, so the title was not compared with them."),
    descriptionItem(body, template, merged, url),
    issueItem({ title, body }, template, merged, url),
    baseItem(baseBranch, merged, url),
    oneCommitResult,
    talks
      ? conversationsItem(talks.conversations.map((c) => c.resolved), talks.complete, url)
      : unknown("conversations", "Open conversations", "GitHub didn't say which review conversations are resolved. Look on the pull request's page."),
    aiItem([...(guide ? [{ name: "contributing guide", doc: guide }] : []), ...(template ? [{ name: "pull request template", doc: template }] : [])]),
    testsResult,
  ].filter((item) => item !== null);
  return { items: items.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)) };
}
