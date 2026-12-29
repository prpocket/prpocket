// Copied from docs/API.md section 3.
import type { AgentId } from "../agents.ts";
import type { MergedLately } from "../profile/merged.ts";
import type { AssignedSource } from "./assigned.ts";
import type { EditSource, Reaction } from "./edit.ts";
import type { ManageView, Person, StateChange, WaitingChecks } from "./manage.ts";
import type { Profile } from "../profile/profile.ts";
import type { CheckResult, TeamSource } from "../team/team.ts";
import type { TicketInfo, TicketSource } from "./tickets.ts";

export type Badge = "needs_reply" | "ci_failing" | "conflict" | "bot_review" | "approved" | "ci_waiting" | "stale"
  /** Only on pull requests someone else opened. */
  | "review_requested" | "new_commits";

/** `author`: the user opened it. `reviewer`: someone else did, and the user's review matters. */
export type Role = "author" | "reviewer";

export interface RunStage {
  label: string;
  state: "waiting" | "running" | "done" | "failed";
  startedAt?: string;
  seconds?: number;
}

/** "ask" answers a question and changes nothing. */
export type RunMode = "change" | "ask";

/** How strong a model the user chose. Missing when it was left to Claude. */
export type RunModel = "faster" | "stronger";

/** What Claude says it did, item by item. */
export interface RunReport {
  summary: string;
  items: { status: "done" | "partly" | "not_done"; text: string }[];
  tests?: { result: "passed" | "failed" | "not_run"; note?: string };
  /** What Claude wants the user to look at before pushing. */
  unsure: string[];
}

export interface RunView {
  id: string;
  /** Missing from an older backend, like `mode`. */
  prId?: string;
  state: "queued" | "running" | "staged" | "confirmed" | "failed" | "unknown" | "discarded" | "answered" | "replaced" | "aside";
  mode?: RunMode;
  model?: RunModel;
  /** Who does it. Missing for Claude. */
  agent?: AgentId;
  /** The last question about a change that waits to be pushed. Only GET /runs/:id sends it. */
  question?: RunView;
  /** The other of two tries at the same task. Only GET /runs/:id sends it. */
  other?: Pick<RunView, "id" | "state" | "model" | "agent" | "createdAt">;
  report?: RunReport;
  /** What the project's own check said about the change, run by a machine. Only on a team's. */
  check?: CheckResult;
  /** The team it was a part of. */
  team?: string;
  /** Claude's answer to a question, as Markdown. */
  answer?: string;
  /** The earlier change this one builds on. It comes back if this one is given up. */
  replaces?: string;
  /** The commit Claude read, when it was someone else's PR. Nothing can be changed there. */
  readSha?: string;
  /** Set when an issue is being solved: owner/repo#number. `prId` is then the issue's id. */
  issue?: string;
  /** Missing from an older backend, like `branch` and `follows`. */
  about?: RunAbout;
  /** The branch a push goes to. */
  branch?: string;
  /** The earlier run it continues, whether or not it replaces it. */
  follows?: string;
  /** How many pictures went along. They are deleted when it ends. */
  references?: number;
  instruction: string;
  stagedSha?: string;
  reason?: string;
  logUrl?: string;
  /** Live progress. Only GET /runs/:id sends it. */
  stages?: RunStage[];
  createdAt: string;
}

/** What a run is about, also after the pull request was closed. */
export interface RunAbout {
  kind: "pr" | "issue";
  owner: string;
  repo: string;
  /** Missing on an old run whose pull request is gone. `owner` and `repo` are then the user's fork. */
  number?: number;
  /** The key of a Jira ticket, in place of a number. */
  ticket?: string;
  title?: string;
}

/** A run in the history. `getRun` has the rest. */
export interface RunLine extends Pick<RunView, "id" | "prId" | "mode" | "state" | "agent" | "about" | "branch" | "createdAt"> {
  /** The earlier run it answers. Missing from an older backend. */
  follows?: string;
  /** The team it was a part of. */
  team?: string;
  /** The start of what the user asked. */
  asked: string;
  /** The start of what came of it, as Markdown. */
  result?: string;
}

/** `waiting`, `working` and `week` come with the first page only. */
export interface RunHistory {
  /** Finished changes that were neither pushed nor discarded. */
  waiting?: RunLine[];
  working?: RunLine[];
  week?: { changes: number; pushed: number; answers: number };
  items: RunLine[];
  next?: string;
}

export type HistoryFilter = "changes" | "questions";

export interface PrSummary {
  id: string;
  owner: string;
  repo: string;
  number: number;
  title: string;
  url: string;
  badges: Badge[];
  /** Missing from an older backend, which only knows the user's own. */
  role?: Role;
  /** Who opened it. Only sent for `reviewer`. */
  author?: string;
  updatedAt: string;
  activeRun?: RunView;
  /** Still being worked on. Lists only say so when it is, and an older backend never does. */
  draft?: boolean;
  /** No notifications about it. Missing from an older backend, and when there would be none anyway. */
  muted?: boolean;
}

export interface PrThread {
  id: string;
  author: string;
  isBot: boolean;
  body: string;
  path?: string;
  line?: number;
  url: string;
  at: string;
  /** Inline comments only: comments with the same value are one conversation. */
  conversation?: string;
  /** Inline comments only. Missing when GitHub did not say. */
  resolved?: boolean;
  /** The code it was about has changed since. */
  outdated?: boolean;
  /** The conversation's own id, to reply to it or resolve it. Missing from an older backend, like the next two. */
  thread?: string;
  canReply?: boolean;
  /** Whether the user may resolve it, or open it again when it is resolved. */
  canResolve?: boolean;
  /** How often each was given. */
  reactions?: Partial<Record<Reaction, number>>;
}

export interface PrCheck {
  name: string;
  state: "passed" | "failed" | "running" | "waiting_approval";
  url: string;
}

export interface SetupReport {
  /** For Claude. `setupFor` says it for the agent the user chose. */
  ready: boolean;
  /** The workflow works, but a newer one is available. */
  outdated?: boolean;
  /** Which version of the workflow is there. Missing from an older backend, like `agents`. */
  version?: number;
  /** The agents that have a key there. */
  agents?: AgentId[];
  checks: { id: string; status: "ok" | "missing" | "unknown"; message: string }[];
}

export interface Reviewer {
  login: string;
  isBot: boolean;
  state: "requested" | "approved" | "changes_requested" | "commented" | "dismissed";
}

export interface RunDiff {
  stagedSha: string;
  files: { path: string; patch?: string; additions: number; deletions: number; note?: string }[];
  /** Set when Claude merged the project's code. `files` then has only those that needed a decision. */
  merge?: { from: string; otherFiles: number };
  truncated: boolean;
  /** What the pushed commit will say. Missing from an older backend. */
  message?: string;
  compareUrl: string;
  /** Set when pushing would leave the PR with more than one commit and they can be combined. */
  oneCommit?: OneCommit;
}

export interface OneCommit {
  /** The project asks for one commit per pull request. */
  wanted: boolean;
  /** Commits the PR has, or would have, not counting merges. */
  commits: number;
  /** The message the combined commit gets. */
  message: string;
}

/** Every change in a pull request, for reading before a review. */
export interface PrFiles {
  /** The commit these files are from. Sent back with the review. */
  headSha: string;
  files: { path: string; patch?: string; additions: number; deletions: number; note?: string }[];
  truncated: boolean;
  url: string;
  /** How many comments on lines a review may have. Missing from an older backend, which would drop them. */
  lineComments?: number;
}

export type ReviewEvent = "approve" | "request_changes" | "comment";

export interface LineComment {
  path: string;
  /** In the new file for RIGHT, in the old one for LEFT. */
  line: number;
  side: "LEFT" | "RIGHT";
  body: string;
}

/** One thing a project usually expects of a pull request. */
export interface CheckupItem {
  id: string;
  status: "ok" | "warn" | "unknown";
  title: string;
  /** One or two plain sentences: what was found, and what to do. */
  detail: string;
  url?: string;
  /** What to ask Claude, when a change to the code would fix it. */
  ask?: string;
}

/** What the user wants to be notified about, by kind. */
export type Choices = Record<string, boolean>;

export interface Me {
  login: string;
  installations: string[];
}

export interface PrDetail extends PrSummary {
  headSha: string;
  /** The description, as GitHub Markdown. */
  body: string;
  baseBranch: string;
  /** Commits on the base branch that this PR lacks. */
  behindBy?: number;
  /** Not ready for review yet. Missing from an older backend. */
  draft?: boolean;
  reviewers: Reviewer[];
  /** These three are missing from an older backend. */
  labels?: Label[];
  assignees?: string[];
  /** Whether the user is on the project's team. */
  canTriage?: boolean;
  latestRun?: RunView;
  /** The last question about this PR, with Claude's answer once there is one. */
  latestQuestion?: RunView;
  head: { owner: string; repo: string; branch: string };
  threads: PrThread[];
  checks: PrCheck[];
  setup: SetupReport;
  /** Where Claude runs. Missing when the user has no fork of someone else's project, or from an older backend. */
  home?: { owner: string; repo: string };
  /** Set when the PR has more than one commit and they can be combined. */
  oneCommit?: OneCommit;
  /** What is known about the failed checks. Only on the user's own pull requests. */
  failure?: FailureNote;
}

export interface FailureNote {
  /** What stopped them, when it was not the code. Follows "failed because". */
  outside?: string;
  /** GitHub doesn't show their logs to PRPocket. */
  hidden?: boolean;
  /** Where the only one stopped, when its log is hidden. */
  step?: string;
}

export interface ProjectRef {
  owner: string;
  repo: string;
}

/** A project the user added. The counts are missing when GitHub could not say. */
export interface ProjectView extends ProjectRef {
  openPulls?: number;
  openIssues?: number;
}

/** Who a pull request waits for. */
export type Stage = "merge" | "review" | "author" | "draft";

export interface Label {
  name: string;
  color: string;
  description?: string;
}

export interface LabelChoice {
  /** Whether the user is on the project's team. */
  canTriage: boolean;
  all: Label[];
  /** Names of those it has now. */
  on: string[];
}

export type CloseReason = "completed" | "not_planned";

export interface BoardPull {
  number: number;
  title: string;
  url: string;
  author: string;
  isBot: boolean;
  firstTime: boolean;
  stage: Stage;
  why: string;
  /** Since when it waits. */
  since: string;
  updatedAt: string;
  additions: number;
  deletions: number;
  files: number;
  comments: number;
  labels: Label[];
}

export interface BoardIssue {
  number: number;
  title: string;
  url: string;
  author: string;
  createdAt: string;
  comments: number;
  assigned: boolean;
  /** Missing from an older backend. */
  hasPull?: boolean;
  labels: Label[];
}

export interface IssuePage {
  total: number;
  issues: BoardIssue[];
  next?: string;
}

export type IssueFilter = "free" | "starter";

export interface IssueComment {
  author: string;
  isBot: boolean;
  body: string;
  at: string;
  url: string;
}

/** An issue, and how far the user is with solving it. */
export interface IssueView extends ProjectRef {
  id: string;
  number: number;
  title: string;
  url: string;
  open: boolean;
  /** Set when this is a ticket in Jira. `number` is then the one in its key. */
  ticket?: TicketInfo;
  canTriage: boolean;
  canClose: boolean;
  body: string;
  author: string;
  /** Missing from an older backend, and for a ticket. */
  authorIsBot?: boolean;
  createdAt: string;
  labels: Label[];
  assignees: string[];
  /** Open pull requests that solve it. */
  pulls: { number: number; url: string; author: string }[];
  /** The newest ones, oldest first. */
  comments: IssueComment[];
  totalComments: number;
  setup: SetupReport;
  /** Where Claude works. Missing when the user has no fork yet. */
  home?: ProjectRef;
  branch?: string;
  /** GitHub's page for opening the pull request, once something was pushed. */
  openUrl?: string;
  latestRun?: RunView;
  latestQuestion?: RunView;
}

/** An issue whose title is much like another one's. */
export interface SimilarIssue {
  number: number;
  title: string;
  url: string;
  /** "done" was closed as solved, "closed" for any other reason. */
  state: "open" | "done" | "closed";
  /** When it was closed, or opened if it is still open. */
  at: string;
}

/** A start for the text of a pull request that is about to be opened. */
export interface PullDraft {
  title: string;
  body: string;
  /** Whether `body` is the project's own template. */
  template: boolean;
  /** GitHub's page for opening it, without the text. */
  url: string;
}

/** An issue the user started on. */
export interface StartedIssue extends ProjectRef {
  id: string;
  number: number;
  /** A ticket's key, such as WEB-12. */
  ticket?: string;
  title: string;
}

/** What was merged since a project's latest release. */
export interface ReleaseNotes extends ProjectRef {
  /** Missing when there is none. Then it is about the last 30 days. */
  release?: { tag: string; url: string };
  since: string;
  /** How many were merged. The groups can have fewer. */
  total: number;
  groups: { title: string; pulls: { number: number; title: string; url: string; author: string }[] }[];
  thanks: string[];
  /** All of it, ready to paste. */
  markdown: string;
}

/** What is open in a project. */
export interface Board extends ProjectRef {
  url: string;
  totalPulls: number;
  totalIssues: number;
  pulls: BoardPull[];
  /** The newest ones, on the first page only. */
  issues: BoardIssue[];
  /** Where the next issues start. */
  nextIssues?: string;
  next?: string;
}

export interface PrPage {
  items: PrSummary[];
  nextCursor?: string;
  syncedAt: string;
}

/** Something that happened, in the user's inbox. */
export interface NewsItem {
  id: string;
  /** A newer server may send kinds this app doesn't know. */
  kind: string;
  /** What happened, in one line. */
  text: string;
  /** For a run on an issue, the issue's. */
  prId: string;
  /** Set when it is about a run. */
  runId?: string;
  /** Set when it is about a team. `runId` is then the newest of its runs. */
  teamId?: string;
  /** Who did it. Missing for Claude. */
  agent?: AgentId;
  about?: RunAbout;
  at: string;
  read: boolean;
  /** False when the server has no page for the pull request any more. */
  open?: boolean;
}

export interface NewsPage {
  items: NewsItem[];
  /** All that are unread, not only on this page. */
  unread: number;
  next?: string;
}

/** `prId`: news about the pull request itself, not about runs on it. `until`: everything up to then. */
export type NewsMark = ({ ids: string[] } | { prId: string } | { runId: string } | { teamId: string } | { until: string }) & { as: "read" | "unread" | "done" };

export interface StartOptions {
  /** Adds the failing checks' output. */
  includeFailures?: boolean;
  mode?: RunMode;
  model?: RunModel;
  /** Id of the run this one replies to. */
  follows?: string;
  /** Starts over next to the finished change, which is set aside so the user can compare them. */
  another?: boolean;
  /** Who does it, when that isn't the AI the user chose. */
  agent?: AgentId;
  /** The id is an issue's, not a pull request's. */
  onIssue?: boolean;
  /** Ids from `addReference`. */
  references?: string[];
}

export interface PrSource extends TicketSource, EditSource, AssignedSource, TeamSource {
  list(cursor?: string, role?: Role): Promise<PrPage>;
  get(id: string): Promise<PrDetail>;
  /** Asks the backend to fetch from GitHub again. */
  refresh(): Promise<void>;
  /** `requestKey` is reused on a retry, so Claude is never started twice. */
  startRun(prId: string, instruction: string, requestKey: string, options?: StartOptions): Promise<RunView>;
  /** Keeps a JPEG, as base64, for the next run that names its id. `frame`: it is a moment of a video. */
  addReference(data: string, frame: boolean): Promise<{ id: string }>;
  /** Opens a PR in the user's fork that adds the workflow Claude runs in. */
  openSetup(prId: string, onIssue?: boolean): Promise<{ url: string; check: string | null }>;
  /** Merges the original project's latest code into the PR's branch. False when it was already there. */
  updateBranch(prId: string): Promise<{ updated: boolean }>;
  /**
   * Runs the failed checks again. Without `push` GitHub is only asked, and `started: false` means that it
   * doesn't let the user. With it, the last commit is saved again on the branch, which starts every check.
   */
  rerunChecks(prId: string, headSha: string, push?: boolean): Promise<{ started: boolean; headSha: string }>;
  getRun(id: string): Promise<RunView>;
  getDiff(id: string): Promise<RunDiff>;
  /** Pushes the commit the user reviewed to the PR. `oneCommit` combines it with the PR's earlier commits, replacing the branch's history. */
  confirmRun(id: string, stagedSha: string, oneCommit?: boolean): Promise<RunView>;
  /** Combines the PR's commits into one, replacing the branch's history. Refused when it moved past `headSha`. */
  squash(prId: string, headSha: string): Promise<{ headSha: string }>;
  discardRun(id: string): Promise<RunView>;
  /** Makes a try that was set aside the current one. The other takes its place. */
  keepRun(id: string): Promise<RunView>;
  /** Everything Claude did for the user, newest first. */
  listRuns(options: { before?: string; filter?: HistoryFilter }): Promise<RunHistory>;
  /** Forgets a finished run. Nothing changes on GitHub. */
  /** What was said before a run in the same chat, oldest first. */
  getEarlier(id: string): Promise<RunLine[]>;
  deleteRun(id: string): Promise<void>;
  getFiles(prId: string): Promise<PrFiles>;
  /** Posts a review on GitHub as the user. Refused when the PR moved past `headSha`. */
  submitReview(prId: string, event: ReviewEvent, body: string, headSha: string, comments?: LineComment[]): Promise<{ url: string }>;
  /** Posts a reply in a review conversation as the user. */
  replyTo(prId: string, thread: string, body: string): Promise<void>;
  setResolved(prId: string, thread: string, resolved: boolean): Promise<void>;
  getCheckup(prId: string): Promise<{ items: CheckupItem[] }>;
  /** `issues` is missing from an older backend. */
  listProjects(): Promise<{ items: ProjectView[]; suggestions: ProjectRef[]; issues?: StartedIssue[] }>;
  listIssues(project: ProjectRef, options: { after?: string; filter?: IssueFilter }): Promise<IssuePage>;
  addProject(project: ProjectRef): Promise<ProjectView>;
  removeProject(project: ProjectRef): Promise<void>;
  getBoard(project: ProjectRef, after?: string): Promise<Board>;
  /** Refused with "not_found" by an older backend. */
  getReleaseNotes(project: ProjectRef): Promise<ReleaseNotes>;
  /** Makes one of an added project's pull requests readable, and answers the id to read it by. */
  openPull(project: ProjectRef, number: number): Promise<{ id: string }>;
  openIssue(project: ProjectRef, number: number): Promise<{ id: string }>;
  getIssue(id: string): Promise<IssueView>;
  /** At most three. A backend from before this answers `not_found`. */
  getSimilar(id: string): Promise<SimilarIssue[]>;
  getPullDraft(id: string): Promise<PullDraft>;
  /** Takes it off the user's list. Its branch is deleted only when nothing was pushed to it. */
  forgetIssue(id: string): Promise<void>;
  /** Posts it on GitHub as the user. */
  answerIssue(id: string, body: string): Promise<{ url: string }>;
  closeIssue(id: string, reason: CloseReason): Promise<void>;
  /** For issues and pull requests alike. */
  getLabels(project: ProjectRef, number: number): Promise<LabelChoice>;
  changeLabels(project: ProjectRef, number: number, change: { add: string[]; remove: string[] }): Promise<{ labels: Label[] }>;
  /** What the user can set on an issue or pull request. */
  getManage(project: ProjectRef, number: number): Promise<ManageView>;
  /** People who can be assigned or asked to review. */
  findPeople(project: ProjectRef, query: string): Promise<{ people: Person[] }>;
  setPerson(project: ProjectRef, number: number, which: "assignees" | "reviewers", login: string, on: boolean): Promise<{ people: Person[] }>;
  /** Closes a pull request without merging it, or reopens it or an issue. */
  setState(project: ProjectRef, number: number, state: "open" | "closed", body?: string): Promise<StateChange>;
  getWaiting(project: ProjectRef, number: number): Promise<WaitingChecks>;
  /** Starts checks that wait for approval, which runs the pull request's code. Refused when it moved past `headSha`. */
  startWaiting(project: ProjectRef, number: number, headSha: string, runs: number[]): Promise<{ started: number }>;
  me(): Promise<Me>;
  /** Anyone's GitHub profile, or the user's own. Public things only. */
  getProfile(login?: string): Promise<Profile>;
  /** The user's own pull requests that were merged in the last 30 days. Null from an older backend. */
  listMerged(): Promise<MergedLately | null>;
  /** Removes everything PRPocket stores about the user, and their account. */
  deleteAccount(): Promise<void>;
  /** Sends notifications to this phone. `welcome` says whether the first one went out. */
  addPhone(expoToken: string): Promise<{ welcome: "sent" | "failed" | "not_needed" }>;
  removePhone(expoToken: string): Promise<void>;
  /** For all of the user's phones. Null from an older backend, which has no choices. */
  getChoices(): Promise<Choices | null>;
  setChoice(kind: string, on: boolean): Promise<void>;
  setMuted(prId: string, muted: boolean): Promise<void>;
  /** The user's inbox, newest first. */
  listNews(options: { before?: string; unread?: boolean }): Promise<NewsPage>;
  markNews(mark: NewsMark): Promise<void>;
}
