// The PR inbox. Storage and GitHub are injected, so it is testable offline.
// Every store call takes the user id: nothing is ever looked up without it.
import type { AgentId } from "../../../packages/agents/src/agents.ts";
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
import type { Glance } from "../../../packages/github/src/glance.ts";
import {
  badgesFor, botReview, isApproved, needsReply, newCommits, reviewersFor, reviewRequested,
  type Badge, type FailureNote, type PrFacts, type Reviewer, type Role,
} from "./badges.ts";
import { ApiError } from "./errors.ts";
import { offerForPull, type OneCommit, type OneCommitReads } from "./one-commit.ts";
import { type Home, readingHome } from "./home.ts";
import { notePr, type NewsStore } from "./news.ts";
import { viewOf, type RunStore, type RunView } from "./runs.ts";
import { type FoundSetup, placeOf, rememberedSetup, type SetupStore } from "./setups.ts";

export interface PrRow {
  id: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  role: Role;
  /** Null on rows stored before this existed, which are all the user's own. */
  author: string | null;
  updatedAt: string;
  facts: PrFacts | null;
  /** The `updatedAt` the facts were read at. */
  factsUpdatedAt: string | null;
  checkedAt: string | null;
  /** When the user last opened it from a project. Null when it is on one of their lists. */
  visitedAt: string | null;
  /** The user wants no news of it. */
  muted: boolean;
  /** When the user last ended that. What came before is not told. */
  unmutedAt: string | null;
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
  /** Records when the lists of these roles were last read. */
  finishSync(userId: string, syncedAt: string, roles: Role[]): Promise<void>;
  getSyncedAt(userId: string, role: Role): Promise<string | null>;
  listRows(userId: string): Promise<PrRow[]>;
  /** One of the user's lists, without what they only visited. Newest first, then by id, starting after the cursor. */
  pageRows(userId: string, role: Role, after: Cursor | null, limit: number): Promise<PrRow[]>;
  getRow(userId: string, id: string): Promise<PrRow | null>;
  /** Puts PRs on a list. Updates what search says of known ones, their role included, keeping their id and facts. */
  savePulls(userId: string, role: Role, pulls: FoundPull[]): Promise<void>;
  saveFacts(userId: string, id: string, update: RowUpdate): Promise<void>;
  /** Notes that these were looked at, and that nothing had changed. */
  touch(userId: string, ids: string[], checkedAt: string): Promise<void>;
  deleteRows(userId: string, ids: string[]): Promise<void>;
}

export type InboxGitHub = ForkInspector & OneCommitReads &
  Pick<
    GitHubRest,
    | "searchOpenPulls"
    | "searchReviewPulls"
    | "getPull"
    | "glance"
    | "listIssueComments"
    | "listReviewComments"
    | "listReviews"
    | "listCommits"
    | "listChecks"
    | "lookIntoFailures"
    | "behindBy"
    | "listFiles"
    | "createReview"
    | "listConversations"
    | "listMergedPulls"
    | "findGuides"
    | "listFolder"
    | "compare"
    | "findFork"
  >;

export interface InboxDeps {
  store: InboxStore;
  /** A client holding this user's token. Only built when GitHub is needed. */
  github: () => Promise<InboxGitHub>;
  runs?: Pick<RunStore, "activeFor" | "latestFor">;
  /** Forks that were ready a short while ago. */
  setups?: SetupStore;
  /** The AI the user chose. */
  agent?: AgentId;
  /** The user's inbox. */
  news?: NewsStore;
  now: () => number;
  /** PRs to read again in a refresh, although nothing says they changed. */
  readAgain?: (row: PrRow) => boolean;
}

export type { Role };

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
  role: Role;
  /** Who opened it. Only for `reviewer`. */
  author?: string;
  updatedAt: string;
  activeRun?: RunView;
  /** Missing on a PR that is on neither list: there is no news of those. */
  muted?: boolean;
}

export interface PrDetail extends PrSummary {
  headSha: string;
  /** The description, as GitHub Markdown. */
  body: string;
  baseBranch: string;
  /** Commits on the base branch that this PR lacks. 0 when unknown. */
  behindBy: number;
  /** Not ready for review yet, as its author sees it. */
  draft: boolean;
  reviewers: Reviewer[];
  labels: { name: string; color: string }[];
  assignees: string[];
  /** Whether the user is on the project's team. Missing when GitHub did not say. */
  canTriage?: boolean;
  latestRun?: RunView;
  /** The last question about this PR, with the answer once there is one. */
  latestQuestion?: RunView;
  head: { owner: string; repo: string; branch: string };
  threads: Omit<PullComment, "reviewState">[];
  checks: Check[];
  /** Whether Claude can run in `home`, and which agents have a key there. */
  setup: SetupReport;
  /** Where the AI runs. Missing when the user has no fork of someone else's project yet. */
  home?: Home;
  oneCommit?: OneCommit;
  /** Only while checks of the user's own PR fail, and something is known. */
  failure?: FailureNote;
}

export const PAGE_SIZE = 30;
export const REFRESH_GAP_MS = 60_000;
/** Limits per refresh, shared by both roles, for GitHub's rate limit and the function's time limit. The rest waits for the next one. */
export const MAX_FULL = 20;
export const MAX_LIGHT = 20;
const RECHECK_MS = 30 * 60_000;
/** How long checks that look the same from afar are taken as unchanged. A workflow that waits for approval may not show from there. */
export const TRUST_LOOK_MS = 2 * 3_600_000;
/** How long a PR opened from a project stays available without being opened again. */
export const KEEP_VISITED_MS = 30 * 86_400_000;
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
  badges: badgesFor(row.facts, row.updatedAt, now, row.role),
  role: row.role,
  ...(row.role === "reviewer" && row.author ? { author: row.author } : {}),
  updatedAt: new Date(row.updatedAt).toISOString(),
  ...(row.facts?.draft ? { draft: true } : {}),
  ...(row.visitedAt ? {} : { muted: row.muted }),
});

// Facts from before something was tracked, or read for the other role, are read again.
const changed = (row: PrRow): boolean =>
  !row.facts || (row.role === "author" ? row.facts.botReview : row.facts.newCommits) === undefined || !row.factsUpdatedAt || Date.parse(row.factsUpdatedAt) !== Date.parse(row.updatedAt);

/** Checks and conflicts can change without touching the PR's `updatedAt`. */
function unsettled(row: PrRow, now: number): boolean {
  const facts = row.facts!;
  return (
    facts.mergeablePending ||
    facts.checks.some((state) => state !== "passed") ||
    now - Date.parse(row.checkedAt ?? row.updatedAt) > RECHECK_MS
  );
}

const pullFacts = (pull: PullDetail, before: PrFacts | null) => ({
  ...(pull.draft ? { draft: true } : {}),
  conflict: pull.mergeable === null ? (before?.conflict ?? false) : !pull.mergeable,
  mergeablePending: pull.mergeable === null,
  ...(pull.head && pull.baseBranch ? { between: { base: pull.baseBranch, head: pull.head } } : {}),
  ...(before?.failure ? { failure: before.failure } : {}),
});

/** One look at many. Without it every one of them is read, as if it had changed. */
async function lookAt(github: InboxGitHub, rows: PrRow[]): Promise<Map<string, Glance>> {
  try {
    const looks = await github.glance(rows);
    return new Map(rows.flatMap((row, i) => (looks[i] ? [[row.id, looks[i]] as const] : [])));
  } catch (error) {
    if (stopsAll(error)) throw error;
    console.error("could not look at several pull requests at once:", (error as Error).message);
    return new Map();
  }
}

function looksTheSame({ facts }: PrRow, look: Glance | undefined, now: number): boolean {
  if (!look || !facts?.seen || facts.mergeablePending) return false;
  return look.headSha === facts.headSha && look.conflict === facts.conflict && look.checks === facts.seen.look && now - facts.seen.at < TRUST_LOOK_MS;
}

/** What to compare the next look with. Nothing when checks are missing, or wait for an approval that doesn't show from afar. */
const seenAs = (look: Glance | undefined, headSha: string, checks: Check[], now: number): Pick<PrFacts, "seen"> =>
  look?.checks && look.headSha === headSha && checks.length > 0 && checks.every((c) => c.state !== "waiting_approval") ? { seen: { look: look.checks, at: now } } : {};

const reviewFacts = (row: PrRow, pull: PullDetail, login: string, reviews: PullComment[], checks: Check[], asked: boolean): PrFacts => ({
  headSha: pull.headSha,
  needsReply: false,
  approved: isApproved(row.author ?? "", reviews),
  reviewRequested: reviewRequested(login, pull, asked),
  newCommits: newCommits(login, pull.headSha, reviews),
  ...pullFacts(pull, row.facts),
  checks: checks.map((c) => c.state),
});

/** For a read that starts before it is certain to be used, so that its failure is only seen where it is awaited. */
export function early<T>(read: Promise<T>): Promise<T> {
  read.catch(() => undefined);
  return read;
}

/** What was said and done on a PR. Needs only its number, so it can be read at the same time as the PR itself. */
async function readTalk(github: InboxGitHub, row: PrRow) {
  const [issue, inline, reviews, commits] = await Promise.all([
    github.listIssueComments(row),
    github.listReviewComments(row),
    github.listReviews(row),
    // Only tells whether the user answered on their own PR.
    row.role === "reviewer" ? [] : github.listCommits(row),
  ]);
  return { comments: [...issue, ...inline, ...reviews.map(({ commitId: _, ...review }) => review)], reviews, commits };
}

async function readAll(github: InboxGitHub, row: PrRow, pull: PullDetail, login: string, talk: ReturnType<typeof readTalk>, reading = github.listChecks(row.owner, row.repo, pull.headSha)) {
  const [{ comments, reviews, commits }, checks] = await Promise.all([talk, reading]);
  const facts: PrFacts = row.role === "reviewer" ? reviewFacts(row, pull, login, reviews, checks, !!row.facts?.reviewRequested) : {
    headSha: pull.headSha,
    needsReply: needsReply(login, comments, commits),
    approved: isApproved(login, reviews),
    botReview: botReview(login, comments, reviews, commits),
    ...pullFacts(pull, row.facts),
    checks: checks.map((c) => c.state),
  };
  return { facts, comments, checks, reviews };
}

/** Starts reading what the list says about a PR. The rest follows once the PR itself is known. */
function startFacts(github: InboxGitHub, row: PrRow, login: string, asked: boolean): (pull: PullDetail) => Promise<PrFacts> {
  if (row.role === "reviewer") {
    // A PR to review needs none of its comments for the list.
    const reading = early(github.listReviews(row));
    return async (pull) => {
      const [reviews, checks] = await Promise.all([reading, github.listChecks(row.owner, row.repo, pull.headSha)]);
      return reviewFacts(row, pull, login, reviews, checks, asked);
    };
  }
  const talk = early(readTalk(github, row));
  return async (pull) => (await readAll(github, row, pull, login, talk)).facts;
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

const keyOf = (pr: { owner: string; repo: string; number: number }): string => `${pr.owner}/${pr.repo}#${pr.number}`;

/** A limit or a bad token. Trying anything else would fail the same way. */
const stopsAll = (error: unknown): boolean => !(error instanceof GitHubError) || error.rateLimited || error.status === 401;

/** Each role gets half of the places, and what the other one leaves free. */
function share(rows: PrRow[], max: number): PrRow[] {
  const own = rows.filter((r) => r.role === "author");
  const others = rows.filter((r) => r.role === "reviewer");
  const forOthers = Math.min(others.length, Math.max(max / 2, max - own.length));
  return [...own.slice(0, max - forOthers), ...others.slice(0, forOthers)];
}

/** Finds the open PRs of both roles and reads the ones that changed or are still unsettled. */
export async function refresh(deps: InboxDeps, user: User): Promise<{ syncedAt: string }> {
  const claim = await deps.store.claimSync(user.id, deps.now(), REFRESH_GAP_MS);
  if (!claim.ok) throw new ApiError("rate_limited", "refreshed a moment ago; try again shortly", claim.retryAfter);

  // As it was until now, to tell what is new. Read while GitHub answers, so it costs no time.
  const before = early(Promise.all([deps.news ? deps.store.listRows(user.id) : [], deps.news ? deps.store.getSyncedAt(user.id, "reviewer") : null]));
  const github = await deps.github();
  const [found, reviews] = await Promise.all([
    github.searchOpenPulls(user.login),
    github.searchReviewPulls(user.login).catch((error: unknown) => {
      if (stopsAll(error)) throw error;
      // The user's own PRs are still worth reading. The reviewer list keeps its old time.
      console.error("could not find pull requests to review:", (error as Error).message);
      return null;
    }),
  ]);
  const [stored, reviewsAt] = await before;
  const known = new Map(stored.map((r) => [r.id, r]));
  const own = new Set(found.pulls.map(keyOf));
  const toReview = (reviews?.pulls ?? []).filter((p) => !own.has(keyOf(p)));
  await Promise.all([deps.store.savePulls(user.id, "author", found.pulls), deps.store.savePulls(user.id, "reviewer", toReview)]);

  const open = new Set([...own, ...toReview.map(keyOf)]);
  const rows = await deps.store.listRows(user.id);
  // Only a whole list shows that a PR is no longer open, and only for the role it lists.
  const whole = { author: found.complete, reviewer: reviews?.complete ?? false };
  const isGone = (r: PrRow) =>
    r.visitedAt ? deps.now() - Date.parse(r.visitedAt) > KEEP_VISITED_MS : whole[r.role] && !open.has(keyOf(r));
  await deps.store.deleteRows(user.id, rows.filter(isGone).map((r) => r.id));

  // Rows missing from a cut-off list stay in, so reading them shows when they are closed.
  // One that was only visited is read when it is opened.
  const live = rows.filter((r) => !isGone(r) && !r.visitedAt);
  const asked = new Set(toReview.filter((p) => p.reviewRequested).map(keyOf));
  const outdated = (r: PrRow) => changed(r) || (asked.has(keyOf(r)) && !r.facts!.reviewRequested);
  const full = live
    .filter(outdated)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const light = live
    .filter((r) => !outdated(r) && (unsettled(r, deps.now()) || deps.readAgain?.(r)))
    .sort((a, b) => Date.parse(a.checkedAt ?? a.updatedAt) - Date.parse(b.checkedAt ?? b.updatedAt));

  const save = async (row: PrRow, update: RowUpdate) => {
    await notePr(deps.news, user.id, known.get(row.id), { ...row, facts: update.facts }, reviewsAt, deps.now());
    await deps.store.saveFacts(user.id, row.id, update);
  };
  const read = async (row: PrRow, look?: Glance) => {
    try {
      const factsAt = outdated(row) ? startFacts(github, row, user.login, asked.has(keyOf(row))) : null;
      const pull = await github.getPull(row);
      if (!pull.open) return await deps.store.deleteRows(user.id, [row.id]);
      const checkedAt = new Date(deps.now()).toISOString();
      if (factsAt) {
        await save(row, { facts: await factsAt(pull), factsUpdatedAt: row.updatedAt, checkedAt });
      } else {
        const checks = await github.listChecks(row.owner, row.repo, pull.headSha);
        const { seen: _, ...before } = row.facts!;
        const facts = {
          ...before,
          headSha: pull.headSha,
          ...pullFacts(pull, row.facts),
          checks: checks.map((c) => c.state),
          ...seenAs(look, pull.headSha, checks, deps.now()),
        };
        await save(row, { facts, checkedAt });
      }
    } catch (error) {
      // One unreadable repository must not hide the rest.
      if (stopsAll(error)) throw error;
    }
  };
  // One request tells which of the unchanged ones are worth reading again.
  const quiet = share(light, MAX_LIGHT);
  const [looks] = await Promise.all([quiet.length > 0 ? lookAt(github, quiet) : new Map<string, Glance>(), pool(share(full, MAX_FULL), 4, (row) => read(row))]);
  const same = quiet.filter((r) => !deps.readAgain?.(r) && looksTheSame(r, looks.get(r.id), deps.now()));
  if (same.length > 0) await deps.store.touch(user.id, same.map((r) => r.id), new Date(deps.now()).toISOString());
  await pool(quiet.filter((r) => !same.includes(r)), 4, (row) => read(row, looks.get(row.id)));

  const syncedAt = new Date(deps.now()).toISOString();
  await deps.store.finishSync(user.id, syncedAt, reviews ? ["author", "reviewer"] : ["author"]);
  return { syncedAt };
}

export const encodeCursor = (row: Cursor): string => btoa(`${row.updatedAt}|${row.id}`);

/** Strict, because both parts go into a database filter. */
export function decodeCursor(cursor: string): Cursor {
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
  role: Role = "author",
): Promise<{ items: PrSummary[]; nextCursor?: string; syncedAt: string }> {
  const after = cursor ? decodeCursor(cursor) : null;
  const read = () => deps.store.pageRows(user.id, role, after, PAGE_SIZE + 1);
  let [syncedAt, rows] = await Promise.all([deps.store.getSyncedAt(user.id, role), read()]);
  if (!syncedAt) {
    // This list was never read, so an empty one would be wrong.
    await refresh(deps, user);
    syncedAt = await deps.store.getSyncedAt(user.id, role);
    if (!syncedAt) throw new ApiError("github_error", "GitHub could not list the pull requests; try again");
    rows = await read();
  }
  const page = rows.slice(0, PAGE_SIZE);
  const active = (await deps.runs?.activeFor(user.id, page.map((r) => r.id))) ?? [];
  // A change that its team still works on is not ready to read.
  const runOf = new Map(active.map((run) => [run.prId, viewOf(run.teamWorks ? { ...run, state: "running", note: null } : run)]));
  return {
    items: page.map((row) => ({ ...summary(row, deps.now()), ...(runOf.has(row.id) ? { activeRun: runOf.get(row.id) } : {}) })),
    ...(rows.length > PAGE_SIZE ? { nextCursor: encodeCursor(page[page.length - 1]) } : {}),
    syncedAt: new Date(syncedAt).toISOString(),
  };
}

type SetupReads = ForkInspector & Pick<GitHubRest, "findFork">;

/** On someone else's PR the AI only reads, from the user's own copy of the project. */
export const readingSetup = (github: SetupReads, row: Pick<PrRow, "owner" | "repo">, user: User, setups: SetupStore | undefined, now: number, agent?: AgentId): Promise<FoundSetup> =>
  rememberedSetup(setups, user.id, placeOf(false, row), now, () => findReadingSetup(github, row, user.login), agent);

async function findReadingSetup(github: SetupReads, row: Pick<PrRow, "owner" | "repo">, login: string): Promise<FoundSetup> {
  let home: Home | null;
  try {
    home = await readingHome(github, row, login);
  } catch (error) {
    if (!(error instanceof GitHubError) || error.rateLimited || error.status === 401) throw error;
    home = null;
  }
  return { home, setup: home ? await setupFor(github, { ...home, branch: "" }) : { ready: false, checks: [] } };
}

async function setupFor(github: ForkInspector, head: PullDetail["head"]): Promise<SetupReport> {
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
async function conversationsFor(github: InboxGitHub, row: PrRow): Promise<{ conversations: Conversation[]; canTriage?: boolean }> {
  try {
    return await github.listConversations(row);
  } catch (error) {
    if (error instanceof GitHubError && (error.rateLimited || error.status === 401)) throw error;
    console.error("conversations:", error instanceof Error ? error.message : "unknown error");
    return { conversations: [] };
  }
}

/** Comparing big branches can take GitHub too long. The page is still worth showing without it. */
async function behindFor(github: InboxGitHub, row: PrRow, base: string, head: NonNullable<PullDetail["head"]>): Promise<number | null> {
  try {
    return await github.behindBy(row, base, head);
  } catch (error) {
    if (!(error instanceof GitHubError) || error.rateLimited || error.status === 401) throw error;
    console.error("behind by:", error.message);
    return null;
  }
}

/** Looks into failed checks once. An extra, so the page is there without it. */
async function failureFor(github: InboxGitHub, row: PrRow, headSha: string, checks: Check[]): Promise<PrFacts["failure"]> {
  const failed = checks.filter((c) => c.state === "failed");
  if (failed.length === 0 || checks.some((c) => c.state === "running")) return undefined;
  // The address changes when a check runs again.
  const of = [headSha, ...failed.map((c) => c.url)].join(" ");
  if (row.facts?.failure?.of === of) return row.facts.failure;
  try {
    const found = await github.lookIntoFailures(row.owner, row.repo, headSha);
    // One that nothing is known about may well be the code.
    const all = found !== null && found.length === failed.length;
    if (all && found.every((f) => f.outside)) return { of, says: { outside: found[0].outside } };
    if (all && found.every((f) => f.outside || f.hidden)) return { of, says: { hidden: true, ...(found.length === 1 && found[0].step ? { step: found[0].step } : {}) } };
    return { of, says: null };
  } catch (error) {
    console.error("could not look into failed checks:", error instanceof Error ? error.message : "unknown error");
    return undefined;
  }
}

const gone = () => new ApiError("not_found", "no such pull request");

export async function storedPr(deps: { store: Pick<InboxStore, "getRow"> }, user: User, id: string): Promise<PrRow> {
  const row = UUID.test(id) ? await deps.store.getRow(user.id, id) : null;
  if (!row) throw gone();
  return row;
}

/** A stored PR as it is on GitHub now. Forgets it when it is closed. */
export async function livePull(deps: InboxDeps, user: User, github: InboxGitHub, row: PrRow): Promise<PullDetail> {
  let pull: PullDetail | null = null;
  try {
    pull = await github.getPull(row);
  } catch (error) {
    if (!(error instanceof GitHubError) || error.status !== 404) throw error;
  }
  if (pull?.open) return pull;
  await deps.store.deleteRows(user.id, [row.id]);
  throw gone();
}

/** What decides the second half of a page. */
interface Tip {
  headSha: string;
  baseBranch: string;
  head: PullDetail["head"];
}

const sameTip = (a: Tip, b: Tip): boolean => {
  const text = ({ headSha, baseBranch, head }: Tip) => JSON.stringify([headSha, baseBranch, head && [head.owner, head.repo, head.branch]]);
  return text(a) === text(b);
};

/** One PR, read live from GitHub. Also brings the stored row up to date. */
export async function getPr(deps: InboxDeps, user: User, id: string): Promise<PrDetail> {
  const row = await storedPr(deps, user, id);
  const github = await deps.github();
  const theirs = row.role === "reviewer";
  const talk = early(readTalk(github, row));
  const extras = early(
    Promise.all([
      conversationsFor(github, row),
      deps.runs?.latestFor(user.id, row.id, "change"),
      deps.runs?.latestFor(user.id, row.id, "ask"),
    ]),
  );
  const reading = theirs ? early(readingSetup(github, row, user, deps.setups, deps.now(), deps.agent)) : null;
  const follow = (tip: Tip) => {
    const { head, baseBranch } = tip;
    const checks = early(github.listChecks(row.owner, row.repo, tip.headSha));
    const look = async (): Promise<FoundSetup> => ({ setup: await setupFor(github, head), home: head && { owner: head.owner, repo: head.repo } });
    return {
      tip,
      checks,
      // Only the author is told what to do about them.
      failure: theirs ? undefined : early(checks.then((list) => failureFor(github, row, tip.headSha, list))),
      setup: early(reading ?? (head ? rememberedSetup(deps.setups, user.id, placeOf(true, head), deps.now(), look, deps.agent) : look())),
      behind: early(head && baseBranch ? behindFor(github, row, baseBranch, head) : Promise.resolve(null)),
      // Someone else's branch is not the user's to rewrite.
      offer: theirs ? undefined : early(offerForPull(github, row, tip, user.login, () => checks)),
    };
  };
  // It mostly is where it was, so what depends on that starts now, and starts over when it moved.
  const { headSha, between } = row.facts ?? {};
  const guess = headSha && between ? follow({ headSha, baseBranch: between.base, head: between.head }) : null;
  const pull = await livePull(deps, user, github, row);
  const tip: Tip = { headSha: pull.headSha, baseBranch: pull.baseBranch ?? "", head: pull.head };
  const rest = guess && sameTip(guess.tip, tip) ? guess : follow(tip);
  const [{ facts, comments, checks, reviews }, [{ conversations, canTriage }, run, question], { setup, home }, behindBy, oneCommit, failure] = await Promise.all([
    readAll(github, row, pull, user.login, talk, rest.checks),
    extras,
    rest.setup,
    rest.behind,
    rest.offer,
    rest.failure,
  ]);
  facts.failure = failure;
  const update = {
    title: pull.title,
    url: pull.url,
    updatedAt: pull.updatedAt,
    factsUpdatedAt: pull.updatedAt,
    facts,
    checkedAt: new Date(deps.now()).toISOString(),
  };
  // One that was only visited has no news.
  if (!row.visitedAt) await notePr(deps.news, user.id, row, { ...row, ...update }, null, deps.now());
  await deps.store.saveFacts(user.id, row.id, update);
  return {
    ...summary({ ...row, ...update }, deps.now()),
    headSha: pull.headSha,
    body: (pull.body ?? "").slice(0, MAX_BODY),
    baseBranch: pull.baseBranch ?? "",
    behindBy: behindBy ?? 0,
    draft: pull.draft ?? false,
    reviewers: reviewersFor(row.role === "reviewer" ? (row.author ?? "") : user.login, reviews, pull.requestedReviewers ?? []),
    labels: pull.labels ?? [],
    assignees: pull.assignees ?? [],
    ...(canTriage === undefined ? {} : { canTriage }),
    ...(run ? { latestRun: viewOf(run) } : {}),
    ...(question ? { latestQuestion: viewOf(question) } : {}),
    head: pull.head ?? { owner: "", repo: "", branch: pull.branch },
    threads: markConversations(comments, conversations)
      // A review with no text of its own only groups inline comments.
      .filter((c) => c.body.trim())
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      .slice(-MAX_THREADS)
      .map(({ reviewState: _, ...c }) => ({ ...c, body: c.body.slice(0, MAX_BODY) })),
    checks,
    setup,
    ...(home ? { home } : {}),
    ...(oneCommit ? { oneCommit } : {}),
    ...(failure?.says ? { failure: failure.says } : {}),
  };
}

export type Route = { name: "list"; cursor: string | null; role: Role } | { name: "refresh" } | { name: "detail"; id: string }
  | { name: "files"; id: string }
  | { name: "review"; id: string }
  | { name: "reply" | "resolve"; id: string; thread: string }
  | { name: "checkup"; id: string }
  | { name: "mute"; id: string }
  | { name: "tickets"; id: string }
  | { name: "squash"; id: string }
  | { name: "rerun"; id: string }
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
    if (method === "POST" && rest.length === 2 && rest[1] === "rerun") return { name: "rerun", id: rest[0] };
    if (method === "GET" && rest.length === 2 && rest[1] === "checkup") return { name: "checkup", id: rest[0] };
    if (method === "POST" && rest.length === 4 && rest[1] === "conversations" && (rest[3] === "reply" || rest[3] === "resolve")) {
      return { name: rest[3], id: rest[0], thread: rest[2] };
    }
    if (method === "PUT" && rest.length === 2 && rest[1] === "mute") return { name: "mute", id: rest[0] };
    if (method === "GET" && rest.length === 2 && rest[1] === "tickets") return { name: "tickets", id: rest[0] };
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
