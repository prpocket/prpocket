// The PR inbox. Storage and GitHub are injected, so it is testable offline.
// Every store call takes the user id: nothing is ever looked up without it.
import { checkForkSetup, type ForkInspector, type SetupReport } from "../../../packages/agents/src/setup.ts";
import {
  GitHubError,
  type Check,
  type FoundPull,
  type GitHubRest,
  type PullComment,
  type PullDetail,
} from "../../../packages/github/src/index.ts";
import { type Conversation, markConversations } from "../../../packages/github/src/conversations.ts";
import { badgesFor, botReview, isApproved, needsReply, reviewersFor, type Badge, type PrFacts, type Reviewer } from "./badges.ts";
import { ApiError } from "./errors.ts";
import { viewOf, type RunStore, type RunView } from "./runs.ts";

export interface PrRow {
  id: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  updatedAt: string;
  facts: PrFacts | null;
  /** The `updatedAt` the facts were read at. */
  factsUpdatedAt: string | null;
  checkedAt: string | null;
}

export type RowUpdate = Partial<Pick<PrRow, "title" | "url" | "updatedAt" | "factsUpdatedAt">> & {
  facts: PrFacts;
  checkedAt: string;
};

export interface Cursor {
  updatedAt: string;
  id: string;
}

export interface InboxStore {
  /** Atomically records an attempt, unless the last one was less than `gapMs` ago. */
  claimSync(userId: string, now: number, gapMs: number): Promise<{ ok: true } | { ok: false; retryAfter: number }>;
  finishSync(userId: string, syncedAt: string): Promise<void>;
  getSyncedAt(userId: string): Promise<string | null>;
  listRows(userId: string): Promise<PrRow[]>;
  /** Newest first, then by id, starting after the cursor. */
  pageRows(userId: string, after: Cursor | null, limit: number): Promise<PrRow[]>;
  getRow(userId: string, id: string): Promise<PrRow | null>;
  /** Adds new PRs and updates title, url and updatedAt of known ones, keeping their id and facts. */
  savePulls(userId: string, pulls: FoundPull[]): Promise<void>;
  saveFacts(userId: string, id: string, update: RowUpdate): Promise<void>;
  deleteRows(userId: string, ids: string[]): Promise<void>;
}

export type InboxGitHub = ForkInspector &
  Pick<
    GitHubRest,
    | "searchOpenPulls"
    | "getPull"
    | "listIssueComments"
    | "listReviewComments"
    | "listReviews"
    | "listCommits"
    | "listChecks"
    | "behindBy"
    | "listConversations"
    | "listMergedPulls"
    | "findGuides"
    | "listFolder"
    | "compare"
  >;

export interface InboxDeps {
  store: InboxStore;
  /** A client holding this user's token. Only built when GitHub is needed. */
  github: () => Promise<InboxGitHub>;
  runs?: Pick<RunStore, "activeFor" | "latestFor">;
  now: () => number;
}

/** `author`: the user opened the PR. `reviewer`: someone else did, and the user's review matters. */
export type Role = "author" | "reviewer";

export interface User {
  id: string;
  login: string;
}

export interface PrSummary {
  id: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  badges: Badge[];
  updatedAt: string;
  activeRun?: RunView;
}

export interface PrDetail extends PrSummary {
  headSha: string;
  /** The description, as GitHub Markdown. */
  body: string;
  baseBranch: string;
  /** Commits on the base branch that this PR lacks. 0 when unknown. */
  behindBy: number;
  reviewers: Reviewer[];
  latestRun?: RunView;
  head: { owner: string; repo: string; branch: string };
  threads: Omit<PullComment, "reviewState">[];
  checks: Check[];
  setup: SetupReport;
}

export const PAGE_SIZE = 30;
export const REFRESH_GAP_MS = 60_000;
/** Limits per refresh, for GitHub's rate limit and the function's time limit. The rest waits for the next one. */
export const MAX_FULL = 20;
export const MAX_LIGHT = 20;
const RECHECK_MS = 30 * 60_000;
const MAX_THREADS = 200;
const MAX_BODY = 10_000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIMESTAMP = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/;

const summary = (row: PrRow, now: number): PrSummary => ({
  id: row.id,
  owner: row.owner,
  repo: row.repo,
  number: row.number,
  title: row.title,
  url: row.url,
  badges: badgesFor(row.facts, row.updatedAt, now),
  updatedAt: new Date(row.updatedAt).toISOString(),
});

// Facts from before bot reviews were tracked are read again.
const changed = (row: PrRow): boolean =>
  !row.facts || row.facts.botReview === undefined || !row.factsUpdatedAt || Date.parse(row.factsUpdatedAt) !== Date.parse(row.updatedAt);

/** Checks and conflicts can change without touching the PR's `updatedAt`. */
function unsettled(row: PrRow, now: number): boolean {
  const facts = row.facts!;
  return (
    facts.mergeablePending ||
    facts.checks.some((state) => state !== "passed") ||
    now - Date.parse(row.checkedAt ?? row.updatedAt) > RECHECK_MS
  );
}

const conflictFacts = (pull: PullDetail, before: PrFacts | null) => ({
  conflict: pull.mergeable === null ? (before?.conflict ?? false) : !pull.mergeable,
  mergeablePending: pull.mergeable === null,
});

async function readAll(github: InboxGitHub, row: PrRow, pull: PullDetail, login: string) {
  const [issue, inline, reviews, commits, checks] = await Promise.all([
    github.listIssueComments(row),
    github.listReviewComments(row),
    github.listReviews(row),
    github.listCommits(row),
    github.listChecks(row.owner, row.repo, pull.headSha),
  ]);
  const comments = [...issue, ...inline, ...reviews];
  const facts: PrFacts = {
    headSha: pull.headSha,
    needsReply: needsReply(login, comments, commits),
    approved: isApproved(login, reviews),
    botReview: botReview(login, comments, reviews, commits),
    ...conflictFacts(pull, row.facts),
    checks: checks.map((c) => c.state),
  };
  return { facts, comments, checks, reviews };
}

/** Runs `work` a few at a time, and starts nothing new after a failure. */
async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failure: unknown;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (failure === undefined && next < items.length) {
        try {
          await work(items[next++]);
        } catch (error) {
          failure ??= error;
        }
      }
    }),
  );
  if (failure !== undefined) throw failure;
}

/** Finds the user's open PRs and reads the ones that changed or are still unsettled. */
export async function refresh(deps: InboxDeps, user: User): Promise<{ syncedAt: string }> {
  const claim = await deps.store.claimSync(user.id, deps.now(), REFRESH_GAP_MS);
  if (!claim.ok) throw new ApiError("rate_limited", "refreshed a moment ago; try again shortly", claim.retryAfter);

  const github = await deps.github();
  const found = await github.searchOpenPulls(user.login);
  await deps.store.savePulls(user.id, found.pulls);

  const open = new Set(found.pulls.map((p) => `${p.owner}/${p.repo}#${p.number}`));
  const rows = await deps.store.listRows(user.id);
  const isOpen = (r: PrRow) => open.has(`${r.owner}/${r.repo}#${r.number}`);
  // Only a whole list shows that a PR is no longer open.
  if (found.complete) await deps.store.deleteRows(user.id, rows.filter((r) => !isOpen(r)).map((r) => r.id));

  const live = rows.filter(isOpen);
  const full = live
    .filter(changed)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
    .slice(0, MAX_FULL);
  const light = live
    .filter((r) => !changed(r) && unsettled(r, deps.now()))
    .sort((a, b) => Date.parse(a.checkedAt ?? a.updatedAt) - Date.parse(b.checkedAt ?? b.updatedAt))
    .slice(0, MAX_LIGHT);

  await pool([...full, ...light], 4, async (row) => {
    try {
      const pull = await github.getPull(row);
      if (!pull.open) return await deps.store.deleteRows(user.id, [row.id]);
      const checkedAt = new Date(deps.now()).toISOString();
      if (changed(row)) {
        const { facts } = await readAll(github, row, pull, user.login);
        await deps.store.saveFacts(user.id, row.id, { facts, factsUpdatedAt: row.updatedAt, checkedAt });
      } else {
        const checks = await github.listChecks(row.owner, row.repo, pull.headSha);
        const facts = {
          ...row.facts!,
          headSha: pull.headSha,
          ...conflictFacts(pull, row.facts),
          checks: checks.map((c) => c.state),
        };
        await deps.store.saveFacts(user.id, row.id, { facts, checkedAt });
      }
    } catch (error) {
      // One unreadable repository must not hide the rest. A limit or a bad token stops everything.
      if (!(error instanceof GitHubError) || error.rateLimited || error.status === 401) throw error;
    }
  });

  const syncedAt = new Date(deps.now()).toISOString();
  await deps.store.finishSync(user.id, syncedAt);
  return { syncedAt };
}

const encodeCursor = (row: PrRow): string => btoa(`${row.updatedAt}|${row.id}`);

/** Strict, because both parts go into a database filter. */
function decodeCursor(cursor: string): Cursor {
  let parts: string[] = [];
  try {
    parts = atob(cursor).split("|");
  } catch {
    // Falls through to the check below.
  }
  const [updatedAt = "", id = ""] = parts;
  if (parts.length !== 2 || !TIMESTAMP.test(updatedAt) || !UUID.test(id)) {
    throw new ApiError("invalid_request", "cursor is not valid");
  }
  return { updatedAt, id };
}

export async function listPrs(
  deps: InboxDeps,
  user: User,
  cursor: string | null,
): Promise<{ items: PrSummary[]; nextCursor?: string; syncedAt: string }> {
  const after = cursor ? decodeCursor(cursor) : null;
  // The first visit has nothing stored yet.
  const syncedAt = (await deps.store.getSyncedAt(user.id)) ?? (await refresh(deps, user)).syncedAt;
  const rows = await deps.store.pageRows(user.id, after, PAGE_SIZE + 1);
  const page = rows.slice(0, PAGE_SIZE);
  const active = (await deps.runs?.activeFor(user.id, page.map((r) => r.id))) ?? [];
  const runOf = new Map(active.map((run) => [run.prId, viewOf(run)]));
  return {
    items: page.map((row) => ({ ...summary(row, deps.now()), ...(runOf.has(row.id) ? { activeRun: runOf.get(row.id) } : {}) })),
    ...(rows.length > PAGE_SIZE ? { nextCursor: encodeCursor(page[page.length - 1]) } : {}),
    syncedAt: new Date(syncedAt).toISOString(),
  };
}

async function setupFor(github: InboxGitHub, head: PullDetail["head"]): Promise<SetupReport> {
  const unavailable = (status: "missing" | "unknown", message: string): SetupReport => ({
    ready: status !== "missing",
    checks: [{ id: "workflow-file", status, message }],
  });
  if (!head) return unavailable("missing", "The repository this PR came from no longer exists.");
  try {
    return await checkForkSetup(github, head.owner, head.repo);
  } catch (error) {
    if (!(error instanceof GitHubError) || error.rateLimited || error.status === 401) throw error;
    return unavailable("unknown", "Could not check this repository's setup.");
  }
}

/** Which conversations are resolved is a nice extra: without it the comments are still shown. */
async function conversationsFor(github: InboxGitHub, row: PrRow): Promise<Conversation[]> {
  try {
    return (await github.listConversations(row)).conversations;
  } catch (error) {
    if (error instanceof GitHubError && (error.rateLimited || error.status === 401)) throw error;
    console.error("conversations:", error instanceof Error ? error.message : "unknown error");
    return [];
  }
}

/** One PR, read live from GitHub. Also brings the stored row up to date. */
export async function getPr(deps: InboxDeps, user: User, id: string): Promise<PrDetail> {
  const gone = new ApiError("not_found", "no such pull request");
  const row = UUID.test(id) ? await deps.store.getRow(user.id, id) : null;
  if (!row) throw gone;
  const github = await deps.github();
  let pull: PullDetail;
  try {
    pull = await github.getPull(row);
  } catch (error) {
    if (!(error instanceof GitHubError) || error.status !== 404) throw error;
    await deps.store.deleteRows(user.id, [row.id]);
    throw gone;
  }
  if (!pull.open) {
    await deps.store.deleteRows(user.id, [row.id]);
    throw gone;
  }
  const [{ facts, comments, checks, reviews }, setup, run, behindBy, conversations] = await Promise.all([
    readAll(github, row, pull, user.login),
    setupFor(github, pull.head),
    deps.runs?.latestFor(user.id, row.id),
    pull.head && pull.baseBranch ? github.behindBy(row, pull.baseBranch, pull.head) : null,
    conversationsFor(github, row),
  ]);
  const update = {
    title: pull.title,
    url: pull.url,
    updatedAt: pull.updatedAt,
    factsUpdatedAt: pull.updatedAt,
    facts,
    checkedAt: new Date(deps.now()).toISOString(),
  };
  await deps.store.saveFacts(user.id, row.id, update);
  return {
    ...summary({ ...row, ...update }, deps.now()),
    headSha: pull.headSha,
    body: (pull.body ?? "").slice(0, MAX_BODY),
    baseBranch: pull.baseBranch ?? "",
    behindBy: behindBy ?? 0,
    reviewers: reviewersFor(user.login, reviews, pull.requestedReviewers ?? []),
    ...(run ? { latestRun: viewOf(run) } : {}),
    head: pull.head ?? { owner: "", repo: "", branch: pull.branch },
    threads: markConversations(comments, conversations)
      // A review with no text of its own only groups inline comments.
      .filter((c) => c.body.trim())
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .slice(-MAX_THREADS)
      .map(({ reviewState: _, ...c }) => ({ ...c, body: c.body.slice(0, MAX_BODY) })),
    checks,
    setup,
  };
}

export type Route = { name: "list"; cursor: string | null; role: Role } | { name: "refresh" } | { name: "detail"; id: string }
  | { name: "files"; id: string }
  | { name: "review"; id: string }
  | { name: "checkup"; id: string }
  | { name: "squash"; id: string }
  | { name: "startRun"; id: string }
  | { name: "setup"; id: string }
  | { name: "updateBranch"; id: string };

/** `/prs`, `/prs/refresh` and `/prs/:id`, with or without the `/functions/v1` prefix. */
export function route(method: string, url: string): Route {
  const { pathname, searchParams } = new URL(url);
  const parts = pathname.split("/").filter(Boolean);
  const start = parts.indexOf("prs");
  const rest = parts.slice(start + 1);
  if (start >= 0) {
    if (method === "GET" && rest.length === 0) {
      return { name: "list", cursor: searchParams.get("cursor"), role: searchParams.get("role") === "reviewer" ? "reviewer" : "author" };
    }
    if (method === "POST" && rest.length === 1 && rest[0] === "refresh") return { name: "refresh" };
    if (method === "POST" && rest.length === 2 && rest[1] === "setup") return { name: "setup", id: rest[0] };
    if (method === "POST" && rest.length === 2 && rest[1] === "update-branch") return { name: "updateBranch", id: rest[0] };
    if (method === "POST" && rest.length === 2 && rest[1] === "runs") return { name: "startRun", id: rest[0] };
    if (method === "GET" && rest.length === 2 && rest[1] === "files") return { name: "files", id: rest[0] };
    if (method === "POST" && rest.length === 2 && rest[1] === "review") return { name: "review", id: rest[0] };
    if (method === "POST" && rest.length === 2 && rest[1] === "squash") return { name: "squash", id: rest[0] };
    if (method === "GET" && rest.length === 2 && rest[1] === "checkup") return { name: "checkup", id: rest[0] };
    if (method === "GET" && rest.length === 1) return { name: "detail", id: rest[0] };
  }
  throw new ApiError("not_found", "no such endpoint");
}

/** GitHub's failures in the API's terms. Its messages are not passed on. */
export function toApiError(error: unknown): unknown {
  if (!(error instanceof GitHubError)) return error;
  if (error.rateLimited) return new ApiError("rate_limited", "GitHub's rate limit was reached", error.retryAfter);
  // The only record of what went wrong. The message never holds the token.
  console.error(error.message);
  return new ApiError("github_error", "GitHub could not be read; try again");
}
