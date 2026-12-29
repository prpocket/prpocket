// The demo: made-up pull requests that answer like real ones. Nothing leaves the phone, and
// every start begins from the same state. Names are GitHub's own mascots.
import { type AgentId, AGENTS } from "../agents.ts";
import type { AssignedItem, JiraPerson } from "./assigned.ts";
import { ApiError } from "./http.ts";
import { buildInstruction, EXPLAIN, isActive } from "./logic.ts";
import { withReaction } from "./edit.ts";
import type { ManageView, Milestone, Person } from "./manage.ts";
import { isOpinion } from "./models.ts";
import { attachConversation, groupComments } from "./review.ts";
import type { Profile, ProfileRepo } from "../profile/profile.ts";
import { demoTeams, type TeamOutcome } from "../team/demo.ts";
import type { TeamLine } from "../team/team.ts";
import type { JiraView, TicketCard } from "./tickets.ts";
import type { Board, BoardIssue, BoardPull, IssueView, Label, NewsItem, PrDetail, PrSource, PrSummary, PrThread, ProjectRef, RunDiff, RunLine, RunReport, RunStage, RunView, SetupReport } from "./types.ts";

import { demoNotes } from "./demo-notes.ts";

const HOME = "https://github.com/prpocket/prpocket";
const ME = "octocat";
const SHA = "d3m0d3m0d3m0d3m0d3m0d3m0d3m0d3m0d3m0d3m0";
/** The newest commit of a pull request once a change was pushed to it. */
const PUSHED = "5e1f7c25e1f7c25e1f7c25e1f7c25e1f7c25e1f7";
/** In the demo, everything is ready for every AI, except that one pull request has no key for Gemini. */
const SETUP: SetupReport = {
  ready: true, version: 12, agents: ["claude", "codex", "gemini"],
  checks: (["app-access", "workflow-file", "workflow-version", "actions", "secret"] as const).map((id) => ({ id, status: "ok", message: "" })),
};
/** What was merged lately, and how many hours ago. */
const MERGED: [owner: string, repo: string, number: number, title: string, hours: number][] = [
  ["hubot", "notes-app", 71, "Keep the cursor in place when a note is saved", 3],
  ["hubot", "notes-app", 64, "Show dates in the reader's own time zone", 50],
  ["hubot", "ui-kit", 18, "Buttons say when they are busy", 121],
  ["hubot", "notes-app", 52, "Fix a typo in the setup guide", 420],
];
/** How long the AI seems to work. Long enough to see the steps, short enough to wait for. */
export const DEMO_RUN_MS = 14_000;
const STAGES: [string, number][] = [["Getting your code", 0.15], ["Preparing the project", 0.4], ["Working on the issue", 0.85], ["Checking the result", 1]];
/** For a team, whose change is also checked by a machine. */
const TESTED: [string, number][] = [["Getting your code", 0.1], ["Preparing the project", 0.25], ["Working on the issue", 0.6], ["Checking the result", 0.7], ["Running the project's check", 1]];

const BUG: Label = { name: "bug", color: "d73a4a" };
const EASY: Label = { name: "good first issue", color: "7057ff" };
const IDEA: Label = { name: "enhancement", color: "a2eeef" };
const DOCS: Label = { name: "docs", color: "0075ca" };
const MILESTONES: Milestone[] = [{ number: 1, title: "Version 2.0" }, { number: 2, title: "Later" }];
const PEOPLE: Person[] = [{ login: ME, name: "Mona Lisa" }, { login: "hubot", name: "Hubot" }];

const repo = (name: string, description: string, language: string, color: string, stars: number, owner = ME): ProfileRepo => ({ owner, repo: name, description, language, color, stars, forks: Math.round(stars / 9), isFork: false });
const NOTES = repo("notes-app", "Notes that stay on your phone, and links to share them.", "TypeScript", "3178c6", 1284);
const UI_KIT = repo("ui-kit", "Buttons, dialogs and pickers that everyone can use.", "TypeScript", "3178c6", 342);
const API = repo("api-server", "The small server behind notes-app.", "Go", "00add8", 97);
const DOCS_SITE = repo("docs-site", "How it all works, in plain words.", "MDX", "fcb32c", 18);
const TOOLS = repo("tools", "Little scripts for big chores.", "Python", "3572a5", 56, "hubot");

/** A made-up year that is the same every time: quiet weekends, one long break, a busy autumn. */
function demoYear(now: number, busy: number, hasPrivate: boolean): Profile["contributions"] {
  const today = new Date(now).getUTCDay();
  const days = 52 * 7 + today + 1;
  const counts = Array.from({ length: days }, (_, i) => {
    if (i > 170 && i < 188) return 0;
    const wave = (Math.sin(i * 12.9898) * 43_758.5453) % 1;
    const noise = Math.abs(wave) * (i % 7 === 0 || i % 7 === 6 ? 0.5 : 1) * (i > 270 ? 1.5 : 1);
    return i < days - 12 && noise < 0.28 ? 0 : Math.max(1, Math.round(noise * busy));
  });
  const most = Math.max(...counts);
  const levels = counts.map((c) => (c === 0 ? 0 : Math.min(4, Math.ceil((c / most) * 4)))).join("");
  const total = counts.reduce((sum, c) => sum + c, 0);
  return { from: new Date(now - (days - 1) * 86_400_000).toISOString().slice(0, 10), counts, levels, total: hasPrivate ? total - 120 : total, reviews: busy * 9, hasPrivate };
}

/** Written with a margin, because an editor would remove the spaces that a patch needs. */
const patch = (text: string): string => text.replace(/\n\|/g, "\n").replace(/\n(?=\n|$)/g, "\n ");

type Files = RunDiff["files"];
const SERVICE: Files[number] = { path: "src/share/share.service.ts", additions: 3, deletions: 2, patch: patch(`@@ -12,7 +12,8 @@ export class ShareService {
|   constructor(private http: Http) {}
|
|-  openLink(note: Note) {
|-    return this.http.post("/links", { id: note.id });
|+  createShareLink(note: Note, days = 7) {
|+    const expiresAt = addDays(new Date(), days);
|+    return this.http.post("/links", { id: note.id, expiresAt });
|   }
| }`) };
const DIALOG: Files[number] = { path: "src/share/ShareDialog.tsx", additions: 1, deletions: 0, patch: patch(`@@ -1,3 +1,4 @@
| import { Dialog } from "../ui";
|+import { ErrorNote } from "../ui/ErrorNote";
|
| export function ShareDialog() {`) };
const TEST: Files[number] = { path: "src/share/share.service.test.ts", additions: 3, deletions: 0, patch: patch(`@@ -8,0 +9,3 @@
|+test("an expired link is refused", async () => {
|+  await expect(open(expired)).rejects.toThrow();
|+});`) };

const REPORT: RunReport = {
  summary: "Renamed the method as the reviewer asked, and the dialog now shows an error when the link can't be made.",
  items: [{ status: "done", text: "Rename openLink to createShareLink" }, { status: "done", text: "Show an error in the dialog" }, { status: "not_done", text: "Add a test - you didn't ask for one, but the reviewer may" }],
  tests: { result: "passed", note: "npm test, 214 tests" },
  unsure: ["Links made before this change keep working. Is that what you want?"],
};

interface DemoRun extends RunView {
  mode: "change" | "ask";
  prId: string;
  /** When it is finished, on the demo's clock. */
  doneAt: number;
  outcome: TeamOutcome & { files?: Files };
}

interface Options {
  /** The AI the user chose. */
  agent?: () => AgentId;
  now?: () => number;
  /** Told after anything that changes what is on screen. */
  onWrite?: () => void;
  /** How long an answer takes, to feel like a real one. */
  delay?: number;
}

export function createDemo({ now = Date.now, onWrite = () => undefined, agent = () => "claude", delay = 200 }: Options = {}): PrSource {
  const at = (hours: number) => new Date(now() - hours * 3_600_000).toISOString();
  const missing = (what: string) => new ApiError("not_found", 404, `This ${what} isn't part of the demo.`);
  const shorten = (text: string) => text.split("\n")[0].slice(0, 90);
  let count = 100;

  const comment = (id: string, author: string, body: string, hours: number, more: Partial<PrThread> = {}): PrThread => ({ id, author, isBot: false, body, url: HOME, at: at(hours), ...more });
  const inline = { path: SERVICE.path, line: 14, conversation: "c1", thread: "T1", resolved: false, canReply: true, canResolve: true };
  const pull = (id: string, repo: string, number: number, title: string, hours: number, more: Partial<PrDetail> = {}): PrDetail => ({
    id, owner: ME, repo, number, title, url: HOME, badges: [], role: "author", updatedAt: at(hours),
    headSha: SHA, baseBranch: "main", behindBy: 0, body: "This pull request is part of the demo.", labels: [], assignees: [],
    canTriage: more.role === "reviewer", reviewers: [{ login: "hubot", isBot: false, state: "requested" }],
    head: { owner: ME, repo, branch: `demo-${number}` }, home: { owner: ME, repo }, threads: [], setup: SETUP,
    checks: [{ name: "build", state: "passed", url: HOME }, { name: "test (windows)", state: "passed", url: HOME }],
    ...more,
  });
  const pulls: PrDetail[] = [
    pull("demo-a", "notes-app", 214, "Share a note with a link that expires", 1, {
      badges: ["needs_reply", "ci_failing"], labels: [IDEA], assignees: [ME],
      body: "### What changed\nA shared note now has **its own link**.\n\n- The link stops working after 7 days\n- Only the owner can make one",
      reviewers: [{ login: "hubot", isBot: false, state: "changes_requested" }],
      threads: [
        comment("1", "hubot", "`openLink` sounds like it opens something. Call it createShareLink?", 3, inline),
        comment("2", "hubot", "Please show an error when the link can't be made.", 3, { ...inline, path: DIALOG.path, line: 3, conversation: "c2", thread: "T2" }),
        comment("c3", "hubot", "Nice work! Two small things and it's ready.", 2, { reactions: { "+1": 1 } }),
      ],
      checks: [{ name: "build", state: "passed", url: HOME }, { name: "test (windows)", state: "failed", url: HOME }],
    }),
    pull("demo-b", "api-server", 88, "Limit sign-in attempts per address", 5, { badges: ["conflict"], behindBy: 12 }),
    pull("demo-c", "ui-kit", 431, "Keep focus inside the dialog while it is open", 20, { badges: ["approved"], reviewers: [{ login: "hubot", isBot: false, state: "approved" }] }),
    pull("demo-d", "ui-kit", 469, "Add a dark theme to the date picker", 30, {
      badges: ["ci_failing"], checks: [{ name: "lint", state: "passed", url: HOME }, { name: "build", state: "failed", url: HOME }],
      failure: { outside: "a download was refused, because its server had too many requests" },
    }),
    pull("demo-e", "docs-site", 12, "Explain how to run the tests", 24 * 40, { draft: true, badges: ["stale"], setup: { ...SETUP, version: 8, outdated: true, agents: ["claude", "codex"] } }),
    pull("demo-r1", "notes-app", 222, "Add filters to the notes list", 2, {
      role: "reviewer", author: "hubot", badges: ["review_requested"], reviewers: [{ login: ME, isBot: false, state: "requested" }], head: { owner: "hubot", repo: "notes-app", branch: "filters" },
      body: "Filter notes by label and by date. The choice stays when you come back to the list.",
      checks: [{ name: "build", state: "passed", url: HOME }, { name: "test (windows)", state: "waiting_approval", url: HOME }],
    }),
    pull("demo-r2", "notes-app", 190, "Fix the date format in exports", 7, { role: "reviewer", author: "hubot", badges: ["new_commits"], reviewers: [{ login: ME, isBot: false, state: "changes_requested" }], head: { owner: "hubot", repo: "notes-app", branch: "dates" } }),
  ];
  const issue = (id: string, number: number, title: string, body: string, more: Partial<IssueView> = {}): IssueView => ({
    id, owner: ME, repo: "notes-app", number, title, body, url: HOME, open: true, canTriage: true, canClose: true, author: "hubot", createdAt: at(26), labels: [], assignees: [], pulls: [], authorIsBot: false,
    comments: [], totalComments: 0, setup: SETUP, home: { owner: ME, repo: "notes-app" }, ...more,
  });
  const issues: IssueView[] = [
    issue("demo-i220", 220, "Export button does nothing on small screens", "### What happens\nOn a phone the **Export** button can be tapped but nothing is saved.\n\n### Steps\n1. Open a note\n2. Tap Export", {
      labels: [BUG, EASY], totalComments: 1, comments: [{ author: "hubot", isBot: false, body: "The button is probably covered by the bottom bar.", at: at(4), url: HOME }],
    }),
    issue("demo-i211", 211, "Say how many notes are selected", "When several notes are selected, the bar should say how many.", { labels: [EASY], assignees: [ME], createdAt: at(80) }),
    issue("demo-i455", 455, "The date picker is hard to read in dark mode", "Its days are grey on black.", { repo: "ui-kit", home: { owner: ME, repo: "ui-kit" }, labels: [BUG], assignees: [ME], createdAt: at(24 * 9), pulls: [{ number: 469, url: HOME, author: ME }] }),
    issue("demo-i9", 9, "The install page skips Windows", "Say how to install it on Windows too.", { repo: "docs-site", home: { owner: ME, repo: "docs-site" }, labels: [DOCS], assignees: [ME], createdAt: at(24 * 21), pulls: [{ number: 14, url: HOME, author: "hubot" }] }),
    issue("demo-i17", 17, "Remember the window size", "It opens small every time.", { assignees: [ME], createdAt: at(24 * 365 * 4) }),
    issue("demo-i148", 148, "Export button does nothing on Android phones", "Tapping Export shows no file.", { open: false, createdAt: at(24 * 60) }),
    issue("demo-i209", 209, "Support dark mode in the editor", "The editor stays white in dark mode.", { labels: [IDEA], assignees: ["hubot"] }),
  ];
  // The first has everything. The second has nothing pinned, private work in the squares and a part that could not be read.
  const profiles = (): Profile[] => [
    {
      login: ME, isYou: true, name: "Mona Lisa", bio: "I make small tools and fix the odd typo. Happy to help with your first pull request.", company: "@github", location: "San Francisco", website: "https://github.blog",
      since: "2011-01-25T18:44:36Z", followers: 25_865, following: 9, starred: 214, repositories: 8, pinnedByStars: false, pinned: [NOTES, UI_KIT, API, DOCS_SITE], recent: [NOTES, DOCS_SITE, { ...TOOLS, owner: ME, isFork: true, stars: 0, forks: 0 }],
      organizations: ["github", "prpocket"], contributions: demoYear(now(), 9, false),
      pulls: {
        opened: 61, merged: 52, elsewhere: 23, counted: 23, projectCount: 7,
        projects: [["hubot", "tools", 9, 56], ["prpocket", "prpocket", 5, 410], ["hubot", "chat-bot", 3, 1890], ["hubot", "weather", 2, 77], ["github", "docs", 2, 18_240], ["hubot", "scripts", 1, 12], ["github", "gitignore", 1, 171_300]]
          .map(([owner, name, merged, stars]) => ({ owner: String(owner), repo: String(name), merged: Number(merged), stars: Number(stars) })),
      },
    },
    {
      login: "hubot", isYou: false, name: "Hubot", bio: "A friendly robot.", since: "2012-08-15T00:00:00Z", followers: 812, following: 1, starred: 3, repositories: 4,
      pinnedByStars: true, pinned: [TOOLS], recent: [TOOLS], contributions: demoYear(now(), 5, true),
    },
  ];
  /** Issues the user opened, newest first. */
  const started = ["demo-i220"];
  const locked = new Set<string>();
  const milestones = new Map<string, Milestone>();
  let projects: ProjectRef[] = [{ owner: ME, repo: "notes-app" }, { owner: ME, repo: "ui-kit" }];
  let jira: JiraView | null = { host: "jira.example.org", project: "NOTE", url: HOME };
  const tickets: TicketCard[] = [
    { key: "NOTE-12", url: HOME, title: "Totals are rounded twice in the yearly report", state: "todo", createdAt: at(20) },
    { key: "NOTE-9", url: HOME, title: "Let people sign in with a passkey", state: "doing", assignee: "Mona Lisa", createdAt: at(50) },
  ];
  const inJira: JiraPerson[] = [{ id: "ada", name: "Ada" }, { id: "hubot", name: "Hubot" }, { id: "mona", name: "Mona Lisa" }, { id: "octo", name: "Octavia" }];
  /** The user's name in Jira. Undefined until they say it. */
  let jiraName: string | null | undefined;
  /** Whoever says they are Hubot sees Jira fail once. */
  let jiraFails = false;
  const requested = new Map<string, Person[]>();
  const choices: Record<string, boolean> = {};

  const runs: DemoRun[] = [];
  const addRun = (more: Pick<DemoRun, "id" | "prId" | "mode" | "state" | "instruction" | "createdAt" | "outcome"> & Partial<DemoRun>): DemoRun => {
    const work = pulls.find((p) => p.id === more.prId) ?? issues.find((i) => i.id === more.prId);
    if (!work) throw missing("run");
    const isPull = "headSha" in work;
    const run: DemoRun = {
      doneAt: 0, logUrl: HOME, branch: isPull ? work.head.branch : `issue-${work.number}`,
      about: { kind: isPull ? "pr" : "issue", owner: work.owner, repo: work.repo, number: work.number, title: work.title },
      ...(isPull ? {} : { issue: `${work.owner}/${work.repo}#${work.number}` }),
      ...more,
    };
    runs.unshift(run);
    return run;
  };
  const finished = (run: DemoRun): DemoRun => Object.assign(run, run.outcome.report ? { report: run.outcome.report, stagedSha: SHA } : {}, run.outcome.answer ? { answer: run.outcome.answer } : {}, run.outcome.check ? { check: run.outcome.check } : {});
  // Two AIs at the same task, ready to compare.
  const guide = "Say how to run a single test, and what to do when the dialog's test fails.";
  finished(addRun({ id: "demo-run-3", prId: "demo-e", mode: "change", state: "aside", instruction: guide, createdAt: at(30), outcome: { files: [DIALOG], report: { summary: "The dialog now says what went wrong, so a failing test is easier to read.", items: [{ status: "done", text: "Say what to do when the dialog's test fails" }, { status: "not_done", text: "Say how to run a single test" }], tests: { result: "failed", note: "npm test, 1 of 214 failed" }, unsure: ["Where should the part about a single test go?"] } } }));
  finished(addRun({ id: "demo-run-4", prId: "demo-e", mode: "change", state: "staged", agent: "codex", model: "stronger", instruction: guide, createdAt: at(29), outcome: { files: [DIALOG, TEST], report: { summary: "The dialog shows an error, and a new test is the example of how to run just one.", items: [{ status: "done", text: "Say what to do when the dialog's test fails" }, { status: "done", text: "Say how to run a single test" }], tests: { result: "passed", note: "npm test, 215 tests" }, unsure: [] } } }));
  addRun({ id: "demo-run-0", prId: "demo-b", mode: "ask", state: "failed", reason: "It took too long and was stopped.", instruction: "Which files are in conflict, and why?", createdAt: at(28), outcome: {} });
  finished(addRun({ id: "demo-run-1", prId: "demo-a", mode: "ask", state: "answered", instruction: "Why does the check fail on Windows only?", createdAt: at(5), outcome: { answer: "Because of the path in `scripts/copy.js`, line 14.\n\nIt joins folders with `/`, so the check on line 21 never matches on Windows." } }));
  const asked = groupComments(pulls[0].threads).flatMap((c) => (c.path ? (attachConversation(c) ?? []) : []));
  finished(addRun({ id: "demo-run-2", prId: "demo-a", mode: "change", state: "staged", instruction: buildInstruction("Do what hubot asked.", asked), createdAt: at(0.4), outcome: { report: REPORT, files: [SERVICE, DIALOG] } }));

  const find = <T extends { id: string }>(list: T[], id: string, what: string): T => {
    const found = list.find((one) => one.id === id);
    if (!found) throw missing(what);
    return found;
  };
  const asideOf = (prId: string) => runs.find((r) => r.prId === prId && r.state === "aside");
  const current = (prId: string) => runs.find((r) => r.prId === prId && r.mode === "change" && isActive(r.state));

  const news: NewsItem[] = [];
  /** Newest first. */
  const addNews = (kind: string, words: string, hours: number, read: boolean, of: PrDetail | DemoRun | TeamLine) => {
    const about: NewsItem["about"] = "headSha" in of ? { kind: "pr", owner: of.owner, repo: of.repo, number: of.number, title: of.title } : of.about;
    const which = "headSha" in of ? { prId: of.id } : "helpers" in of ? { prId: of.prId, teamId: of.id } : { prId: of.prId, runId: of.id, ...(of.agent ? { agent: of.agent } : {}) };
    news.push({ id: `demo-news-${count++}`, kind, text: words, ...which, about, at: at(hours), read, open: true });
    news.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  };
  const runNews = (run: DemoRun, hours: number, read: boolean) => {
    const { name } = AGENTS[run.agent ?? "claude"];
    if (run.mode === "ask") addNews("answered", `${name} answered your question`, hours, read, run);
    else addNews("change_ready", `${name}'s change is ready to read`, hours, read, run);
  };
  runNews(find(runs, "demo-run-2", "run"), 0.4, false);
  runNews(find(runs, "demo-run-1", "run"), 5, true);
  addNews("ci_failing", "A check failed", 1, false, find(pulls, "demo-a", "pull request"));
  addNews("needs_reply", "A maintainer is waiting for you", 2, false, find(pulls, "demo-a", "pull request"));
  addNews("review_requested", "Your review was requested", 2.2, false, find(pulls, "demo-r1", "pull request"));
  addNews("new_commits", "New commits since your review", 7, true, find(pulls, "demo-r2", "pull request"));
  addNews("approved", "Approved", 26, true, find(pulls, "demo-c", "pull request"));
  addNews("conflict", "Merge conflict", 74, true, find(pulls, "demo-b", "pull request"));

  /** Moves the runs along, the way GitHub would. */
  function advance(): void {
    for (const run of runs) {
      if (run.state !== "queued" && run.state !== "running") continue;
      if (now() >= run.doneAt) {
        finished(run).state = run.mode === "ask" ? "answered" : "staged";
        // A team has news of its own.
        if (!run.team) runNews(run, 0, false);
      } else if (now() >= run.doneAt - DEMO_RUN_MS + 1_500) run.state = "running";
    }
  }
  function stagesOf(run: DemoRun): RunStage[] {
    const done = 1 - (run.doneAt - now()) / DEMO_RUN_MS;
    const steps = run.team && run.mode === "change" ? TESTED : STAGES;
    return steps.map(([label, end], i) => {
      const from = i ? steps[i - 1][1] : 0;
      const name = i < 2 ? label : run.mode === "ask" ? ["Reading the code", "Bringing you the answer"][i - 2] : i === 2 && !run.issue ? "Making the change" : label;
      if (done >= end) return { label: name, state: "done", seconds: Math.max(1, Math.round(((end - from) * DEMO_RUN_MS) / 1000)) };
      return done >= from ? { label: name, state: "running", startedAt: new Date(run.doneAt - (1 - from) * DEMO_RUN_MS).toISOString() } : { label: name, state: "waiting" };
    });
  }
  function view(run: DemoRun): RunView {
    const { doneAt: _, outcome: __, ...shown } = run;
    const other = run.mode !== "change" ? undefined : run.state === "aside" ? current(run.prId) : isActive(run.state) ? asideOf(run.prId) : undefined;
    const question = run.state === "staged" ? runs.find((r) => r.mode === "ask" && r.follows === run.id) : undefined;
    return {
      ...shown,
      ...(run.state === "queued" || run.state === "running" ? { stages: stagesOf(run) } : {}),
      ...(other ? { other: { id: other.id, state: other.state, createdAt: other.createdAt, ...(other.model ? { model: other.model } : {}), ...(other.agent ? { agent: other.agent } : {}) } } : {}),
      ...(question ? { question: view(question) } : {}),
    };
  }
  const latest = (prId: string, mode: "change" | "ask") => (mode === "change" ? current(prId) : undefined) ?? runs.find((r) => r.prId === prId && r.mode === mode);
  const latestOf = (prId: string) => {
    const [change, question] = [latest(prId, "change"), latest(prId, "ask")];
    return { latestRun: change && view(change), latestQuestion: question && view(question) };
  };

  function outcomeOf(instruction: string, mode: "change" | "ask", another: boolean, by: AgentId): DemoRun["outcome"] {
    if (mode === "change") {
      return {
        files: another ? [SERVICE, DIALOG, TEST] : [SERVICE, DIALOG],
        report: {
          summary: `This is the demo, so ${AGENTS[by].name} didn't really work on “${shorten(instruction)}”. With your account, what it did for you is here.`,
          items: [{ status: "done", text: "The change below is an example" }, ...(another ? [{ status: "done" as const, text: "This second try also adds a test" }] : [])],
          tests: { result: "passed", note: "npm test, 214 tests" },
          unsure: [],
        },
      };
    }
    if (isOpinion({ instruction })) return { answer: "**Fix one thing first.** (An example from the demo.)\n\n1. `src/share/share.service.ts`, line 14: `days` can be negative, which makes a link that has already expired. Refuse values below 1." };
    if (instruction.startsWith(EXPLAIN.split("\n")[0])) return { answer: "**What it does.** The notes list gets filters for label and date, and remembers them. (An example from the demo.)\n\n**Look here first.** `src/notes/filter.ts`, where both filters are combined.\n\n**What could go wrong.** An empty label hides every note, and there is no test for it.\n\n**Ask the author.** Should the filter also apply to search?" };
    if (instruction.startsWith("Write the title and description")) return { answer: "Title: Make the Export button work on small screens\n\nThe bottom bar covered the button, so taps never reached it. The button now sits above the bar.\n\nFixes #220" };
    return { answer: `This is the demo, so ${AGENTS[by].name} didn't really look at “${shorten(instruction)}”.\n\nWith your account, the answer is here, with the files and lines it relies on.` };
  }

  const summary = ({ id, owner, repo, number, title, url, badges, role, author, updatedAt, muted, draft }: PrDetail): PrSummary => {
    const run = current(id);
    return { id, owner, repo, number, title, url, badges, role, updatedAt, muted, ...(draft ? { draft } : {}), ...(author ? { author } : {}), ...(run ? { activeRun: view(run) } : {}) };
  };
  const boardPull = (p: PrDetail): BoardPull => ({
    number: p.number, title: p.title, url: HOME, author: p.author ?? ME, isBot: false, firstTime: false, since: p.updatedAt, updatedAt: p.updatedAt, additions: 24, deletions: 6, files: 3, comments: p.threads.length, labels: p.labels ?? [],
    ...(p.badges.includes("approved") ? { stage: "merge", why: "Approved" } : p.badges.includes("ci_failing") ? { stage: "author", why: "Checks are failing" } : { stage: "review", why: "No review yet" }),
  });
  const boardIssue = (i: IssueView): BoardIssue => ({ number: i.number, title: i.title, url: HOME, author: i.author, createdAt: i.createdAt, comments: i.totalComments, assigned: i.assignees.length > 0, hasPull: i.pulls.length > 0, labels: i.labels });
  const inProject = <T extends ProjectRef>(list: T[], { repo, owner }: ProjectRef) => list.filter((one) => one.repo === repo && one.owner === owner);
  const openIssues = (p: ProjectRef) => inProject(issues, p).filter((i) => i.open && !i.ticket);
  const item = (p: ProjectRef, number: number): PrDetail | IssueView => {
    const found = [...inProject<PrDetail | IssueView>(pulls, p), ...inProject(issues, p)].find((one) => one.number === number);
    if (!found) throw missing("page");
    return found;
  };
  const person = (login: string): Person => PEOPLE.find((p) => p.login === login) ?? { login };
  const visit = (id: string) => {
    if (!started.includes(id)) started.unshift(id);
    return { id };
  };
  const runLine = (r: DemoRun): RunLine => ({ id: r.id, prId: r.prId, mode: r.mode, state: r.state, about: r.about, branch: r.branch, createdAt: r.createdAt, ...(r.agent ? { agent: r.agent } : {}), ...(r.follows ? { follows: r.follows } : {}), ...(r.team ? { team: r.team } : {}), asked: r.instruction, result: r.report?.summary ?? r.answer });

  const { source: teamSource, advance: moveTeams } = demoTeams({
    now, newId: () => `${count++}`,
    addRun({ endedAgo, answer, report, check, reason, follows, agent, ...rest }) {
      const change = rest.mode === "change";
      const before = follows ? find(runs, follows, "run") : undefined;
      if (change && before) before.state = "replaced";
      const run = addRun({
        ...rest, state: "queued", createdAt: at(endedAgo ?? 0), doneAt: now() + DEMO_RUN_MS, outcome: { answer, report, check, ...(change ? { files: [SERVICE, DIALOG] } : {}) },
        ...(agent !== "claude" ? { agent } : {}), ...(follows ? { follows } : {}), ...(change && follows ? { replaces: follows } : {}),
      });
      if (reason) Object.assign(run, { state: "failed", reason });
      else if (endedAgo !== undefined) finished(run).state = change ? "staged" : "answered";
    },
    getRun: (id) => view(find(runs, id, "run")),
    busy: (prId) => current(prId) !== undefined,
    about(prId) {
      const work = pulls.find((p) => p.id === prId) ?? find(issues, prId, "issue");
      return { kind: "headSha" in work ? "pr" : "issue", owner: work.owner, repo: work.repo, number: work.number, title: work.title };
    },
    discard: (id) => void (find(runs, id, "run").state = "discarded"),
    forget(team) {
      runs.splice(0, runs.length, ...runs.filter((r) => r.team !== team));
      news.splice(0, news.length, ...news.filter((n) => n.teamId !== team));
    },
    note: (kind, words, team, hours, read) => addNews(kind, words, hours, read, team),
    refuse: (code, message) => new ApiError(code, code === "not_found" ? 404 : 409, message),
  });
  /** The runs, and then the teams that wait for them. */
  const move = () => (advance(), moveTeams());
  const checkedRun = (id: string) => (move(), find(runs, id, "run"));

  const source: PrSource = {
    ...teamSource,
    getTeam: (id) => (advance(), teamSource.getTeam(id)),
    listTeams: () => (advance(), teamSource.listTeams()),
    async list(_cursor, role = "author") {
      advance();
      return { items: pulls.filter((p) => p.role === role).map(summary), syncedAt: at(0) };
    },
    async get(id) {
      advance();
      return { ...find(pulls, id, "pull request"), ...latestOf(id) };
    },
    async refresh() {},
    async startRun(prId, instruction, requestKey, { mode = "change", model, follows, another = false, agent: by = agent(), references = [] } = {}) {
      advance();
      const id = `demo-run-${requestKey}`;
      const repeat = runs.find((r) => r.id === id);
      if (repeat) return view(repeat);
      const before = follows ? find(runs, follows, "run") : undefined;
      const active = current(prId);
      if (mode === "change" && active && !another && before?.id !== active.id && before?.follows !== active.id) throw new ApiError("run_active", 409, "There is already a run here.");
      if (another && active) active.state = "aside";
      else if (mode === "change" && active) active.state = "replaced";
      const reading = pulls.some((p) => p.id === prId && p.role === "reviewer");
      const run = addRun({
        id, prId, mode, instruction, state: "queued", createdAt: at(0), doneAt: now() + DEMO_RUN_MS, outcome: outcomeOf(instruction, mode, another, by),
        ...(model ? { model } : {}), ...(by !== "claude" ? { agent: by } : {}), ...(follows ? { follows } : {}), ...(mode === "change" && active && !another ? { replaces: active.id } : {}), ...(reading ? { readSha: SHA } : {}), ...(references.length > 0 ? { references: references.length } : {}),
      });
      return view(run);
    },
    addReference: async () => ({ id: `demo-picture-${count++}` }),
    openSetup: async () => ({ url: HOME, check: "npm test" }),
    async updateBranch(prId) {
      const found = find(pulls, prId, "pull request");
      const updated = (found.behindBy ?? 0) > 0;
      found.behindBy = 0;
      return { updated };
    },
    async rerunChecks(prId, headSha, push) {
      const found = find(pulls, prId, "pull request");
      if (push) Object.assign(found, { badges: [], updatedAt: at(0), failure: undefined, checks: found.checks.map((c) => ({ ...c, state: "passed" })) });
      return { started: push === true, headSha };
    },
    getRun: async (id) => view(checkedRun(id)),
    async getDiff(id) {
      return { stagedSha: SHA, files: checkedRun(id).outcome.files ?? [], truncated: false, message: "Rename openLink and show an error", compareUrl: HOME };
    },
    async confirmRun(id) {
      const run = checkedRun(id);
      if (run.state !== "staged") throw new ApiError("invalid_request", 400, "There is no staged change to push.");
      run.state = "confirmed";
      const other = asideOf(run.prId);
      if (other) other.state = "discarded";
      const target = pulls.find((p) => p.id === run.prId);
      if (target) {
        Object.assign(target, { headSha: PUSHED, badges: [], updatedAt: at(0), checks: target.checks.map((c) => ({ ...c, state: "passed" })) });
      } else find(issues, run.prId, "issue").openUrl = HOME;
      return view(run);
    },
    squash: async () => ({ headSha: SHA }),
    async discardRun(id) {
      const run = checkedRun(id);
      const wasAside = run.state === "aside";
      run.state = "discarded";
      const back = run.mode === "change" && !wasAside ? (runs.find((r) => r.id === run.replaces && r.state === "replaced") ?? asideOf(run.prId)) : undefined;
      if (back) back.state = "staged";
      return view(run);
    },
    async keepRun(id) {
      const run = checkedRun(id);
      const active = current(run.prId);
      if (run.state !== "aside") return view(run);
      if (active && active.state !== "staged") throw new ApiError("run_active", 409, "The other try is still being worked on. Wait for it, or discard it.");
      if (active) active.state = "aside";
      run.state = "staged";
      return view(run);
    },
    async listRuns({ filter }) {
      move();
      const over = runs.filter((r) => !isActive(r.state));
      return {
        waiting: runs.filter((r) => r.state === "staged").map(runLine),
        working: runs.filter((r) => isActive(r.state) && r.state !== "staged").map(runLine),
        week: { changes: runs.filter((r) => r.stagedSha).length, pushed: runs.filter((r) => r.state === "confirmed").length, answers: runs.filter((r) => r.state === "answered").length },
        items: over.filter((r) => !filter || r.mode === (filter === "changes" ? "change" : "ask")).map(runLine),
      };
    },
    async getEarlier(id) {
      const found: RunLine[] = [];
      for (let at = runs.find((r) => r.id === id)?.follows; at; ) {
        const before = runs.find((r) => r.id === at);
        if (before) found.unshift(runLine(before));
        at = before?.follows;
      }
      return found;
    },
    async deleteRun(id) {
      runs.splice(runs.indexOf(checkedRun(id)), 1);
      news.splice(0, news.length, ...news.filter((n) => n.runId !== id));
    },
    getFiles: async () => ({ headSha: SHA, files: [SERVICE, DIALOG, TEST], truncated: false, url: HOME, lineComments: 50 }),
    async submitReview(prId, event, body, _sha, comments = []) {
      const found = find(pulls, prId, "pull request");
      found.badges = [];
      found.reviewers = [{ login: ME, isBot: false, state: event === "approve" ? "approved" : event === "request_changes" ? "changes_requested" : "commented" }];
      if (body) found.threads = [...found.threads, comment(`n${count++}`, ME, body, 0)];
      for (const c of comments) found.threads = [...found.threads, comment(`n${count}`, ME, c.body, 0, { ...inline, path: c.path, line: c.line, conversation: `c${count}`, thread: `T${count++}` })];
      return { url: HOME };
    },
    async replyTo(prId, thread, body) {
      const found = find(pulls, prId, "pull request");
      const first = found.threads.find((t) => t.thread === thread);
      if (first) found.threads = [...found.threads, { ...first, id: `n${count++}`, author: ME, body, at: at(0) }];
    },
    async setResolved(prId, thread, resolved) {
      const found = find(pulls, prId, "pull request");
      found.threads = found.threads.map((t) => (t.thread === thread ? { ...t, resolved } : t));
    },
    getCheckup: async () => ({
      items: [
        { id: "tests", status: "warn", title: "No test changed", detail: "share.service.ts has a test beside it, but it was not changed.", ask: "Add a test" },
        { id: "title", status: "ok", title: "Title", detail: "It follows the project's pattern." },
      ],
    }),
    listProjects: async () => ({
      items: projects.map((p) => ({ ...p, openPulls: inProject(pulls, p).length, openIssues: openIssues(p).length })),
      suggestions: [{ owner: ME, repo: "api-server" }].filter((s) => inProject(projects, s).length === 0),
      issues: started.map((id) => find(issues, id, "issue")).map(({ id, owner, repo, number, title, ticket }) => ({ id, owner, repo, number, title, ...(ticket ? { ticket: ticket.key } : {}) })),
    }),
    listIssues: async (project, { filter }) => {
      const found = openIssues(project).filter((i) => (filter === "free" ? i.assignees.length === 0 : filter === "starter" ? i.labels.includes(EASY) : true));
      return { total: found.length, issues: found.map(boardIssue) };
    },
    async addProject({ owner, repo }) {
      if (inProject(pulls, { owner, repo }).length === 0) throw new ApiError("not_found", 404, `The demo only knows its own projects, such as ${ME}/api-server. Sign in to add ${owner}/${repo}.`);
      if (inProject(projects, { owner, repo }).length === 0) projects = [...projects, { owner, repo }];
      return { owner, repo };
    },
    removeProject: async ({ owner, repo }) => void (projects = projects.filter((p) => p.repo !== repo || p.owner !== owner)),
    getBoard: async (project): Promise<Board> => {
      const [open, waiting] = [inProject(pulls, project), openIssues(project)];
      return { owner: project.owner, repo: project.repo, url: HOME, totalPulls: open.length, totalIssues: waiting.length, pulls: open.map(boardPull), issues: waiting.map(boardIssue) };
    },
    // notes-app has a release, ui-kit has none, and nothing was merged in any other.
    getReleaseNotes: async ({ owner, repo }) => demoNotes(owner, repo, now()),
    async openPull(project, number) {
      const found = inProject(pulls, project).find((p) => p.number === number);
      if (!found) throw missing("pull request");
      return { id: found.id };
    },
    async openIssue(project, number) {
      const found = inProject(issues, project).find((i) => i.number === number);
      if (!found) throw missing("issue");
      return visit(found.id);
    },
    async getIssue(id) {
      advance();
      return { ...find(issues, id, "issue"), ...latestOf(id) };
    },
    async getSimilar(id) {
      const alike = { "demo-i220": "demo-i148", "demo-i148": "demo-i220" }[id];
      if (!alike) return [];
      const { number, title, open, createdAt } = find(issues, alike, "issue");
      return [{ number, title, url: HOME, state: open ? "open" : "done", at: open ? createdAt : at(24 * 41) }];
    },
    async getPullDraft(id) {
      const { title, number } = find(issues, id, "issue");
      return { title, body: `## What does this change?\n\n<!-- One or two sentences -->\n\n## Checklist\n\n- [ ] I added a test\n\nFixes #${number}`, template: true, url: HOME };
    },
    forgetIssue: async (id) => void started.splice(started.indexOf(id), started.includes(id) ? 1 : 0),
    async answerIssue(id, body) {
      const found = find(issues, id, "issue");
      found.comments = [...found.comments, { author: ME, isBot: false, body, at: at(0), url: `${HOME}#${count++}` }];
      found.totalComments++;
      return { url: HOME };
    },
    closeIssue: async (id) => void (find(issues, id, "issue").open = false),
    getLabels: async (project, number) => ({ canTriage: true, on: (item(project, number).labels ?? []).map((l) => l.name), all: [BUG, DOCS, IDEA, EASY] }),
    async changeLabels(project, number, { add, remove }) {
      const found = item(project, number);
      const names = new Set((found.labels ?? []).map((l) => l.name));
      add.forEach((n) => names.add(n));
      remove.forEach((n) => names.delete(n));
      found.labels = [BUG, DOCS, IDEA, EASY].filter((l) => names.has(l.name));
      return { labels: found.labels };
    },
    async getManage(project, number): Promise<ManageView> {
      const found = item(project, number);
      const isPull = "headSha" in found;
      const open = isPull || found.open;
      return {
        kind: isPull ? "pull" : "issue", author: found.author ?? ME, state: open ? "open" : "closed", canTriage: true, canClose: open, canReopen: !open, canEdit: true, canLock: true, locked: locked.has(found.id),
        ...("headSha" in found ? { canDraft: true, draft: found.draft === true } : {}), ...(milestones.has(found.id) ? { milestone: milestones.get(found.id) } : {}),
        assignees: (found.assignees ?? []).map(person), requested: requested.get(found.id) ?? [], suggested: PEOPLE.filter((p) => p.login !== found.author),
      };
    },
    getText: async (project, number) => ({ title: item(project, number).title, body: item(project, number).body }),
    async setText(project, number, text) {
      Object.assign(item(project, number), text);
      return text;
    },
    async setDraft(project, number, draft) {
      const found = item(project, number);
      if ("headSha" in found) found.draft = draft;
    },
    async postComment(project, number, body) {
      const found = item(project, number);
      if ("headSha" in found) found.threads = [...found.threads, comment(`c${count++}`, ME, body, 0)];
      else found.comments = [...found.comments, { author: ME, isBot: false, body, at: at(0), url: `${HOME}#${count++}` }];
    },
    async editComment(project, number, id, body) {
      const found = item(project, number);
      if ("headSha" in found) found.threads = found.threads.map((t) => (t.id === id ? { ...t, body } : t));
    },
    async deleteComment(project, number, id) {
      const found = item(project, number);
      if ("headSha" in found) found.threads = found.threads.filter((t) => t.id !== id);
    },
    async react(project, number, id, content, on) {
      const found = item(project, number);
      if ("headSha" in found) found.threads = withReaction(found.threads, id, content, on ? 1 : -1);
    },
    async setLocked(project, number, on) {
      const { id } = item(project, number);
      if (on) locked.add(id);
      else locked.delete(id);
    },
    getMilestones: async () => MILESTONES,
    async setMilestone(project, number, milestone) {
      const { id } = item(project, number);
      const chosen = MILESTONES.find((m) => m.number === milestone) ?? null;
      if (chosen) milestones.set(id, chosen);
      else milestones.delete(id);
      return chosen;
    },
    findPeople: async (_project, query) => ({ people: PEOPLE.filter((p) => `${p.login} ${p.name}`.toLowerCase().includes(query.toLowerCase())) }),
    async setPerson(project, number, which, login, on) {
      const found = item(project, number);
      const before = which === "assignees" ? (found.assignees ?? []).map(person) : (requested.get(found.id) ?? []);
      const people = [...before.filter((p) => p.login !== login), ...(on ? [person(login)] : [])];
      if (which === "assignees") found.assignees = people.map((p) => p.login);
      else requested.set(found.id, people);
      return { people };
    },
    async setState(project, number, state, body) {
      const found = item(project, number);
      if ("headSha" in found) throw new ApiError("invalid_request", 400, "The demo keeps its pull requests open.");
      found.open = state === "open";
      return { state, ...(body ? { comment: "posted" as const } : {}) };
    },
    getWaiting: async () => ({ headSha: SHA, author: "hubot", canApprove: true, runs: [{ id: 1, name: "test (windows)", url: HOME }], files: [], others: 3, truncated: false, url: HOME }),
    async startWaiting(project, number) {
      const found = item(project, number);
      if ("checks" in found) found.checks = found.checks.map((c) => ({ ...c, state: "passed" }));
      return { started: 1 };
    },
    getPrTickets: async (id) => ({
      tickets: id === "demo-a" ? [{ key: "NOTE-7", url: HOME, title: "Let people share a note without an account", state: "doing", assignee: "Mona Lisa", createdAt: at(90), main: true }] : [],
    }),
    async listTickets({ repo }, { free }) {
      if (repo !== "notes-app" || !jira) return { jira: null, tickets: [] };
      const found = tickets.filter((t) => !free || !t.assignee);
      return { jira, total: found.length, tickets: found };
    },
    async openTicket(_project, key) {
      const card = tickets.find((t) => t.key === key);
      if (!card) throw missing("ticket");
      const id = `demo-${key}`;
      if (!issues.some((i) => i.id === id)) {
        issues.push(issue(id, Number(key.split("-")[1]), card.title, "This ticket is part of the demo.", { ticket: { key, host: "jira.example.org", state: card.state, assignee: card.assignee }, canTriage: false, canClose: false, author: "Hubot" }));
      }
      return visit(id);
    },
    async listAssigned() {
      const failing = jiraFails && jira !== null;
      jiraFails = false;
      const items = issues.filter((i) => i.open && !i.ticket && i.assignees.includes(ME)).map(({ id, owner, repo, number, title, url, createdAt, labels, pulls: covering }): AssignedItem => {
        const pull = covering[0] && { ...covering[0], mine: covering[0].author === ME, id: pulls.find((p) => p.repo === repo && p.number === covering[0].number)?.id };
        return { owner, repo, number, title, url, createdAt, updatedAt: createdAt, labels, ...(started.includes(id) ? { startedId: id } : {}), ...(pull ? { pull } : {}) };
      });
      const mine = tickets.filter((t) => jira && !failing && jiraName && t.assignee === jiraName).map(({ key, title, url, state, createdAt }): AssignedItem => ({
        owner: ME, repo: "notes-app", number: Number(key.split("-")[1]), ticket: key, title, url, state, createdAt, updatedAt: createdAt, labels: [], ...(started.includes(`demo-${key}`) ? { startedId: `demo-${key}` } : {}),
      }));
      return {
        items: [...items, ...mine].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)), more: false,
        jiras: jira ? [{ host: jira.host, project: { owner: ME, repo: "notes-app" }, ...(jiraName === undefined ? {} : { name: jiraName }) }] : [],
        problems: failing ? [{ source: "jira.example.org", message: "Jira didn't answer. Try again in a moment." }] : [],
      };
    },
    listJiraPeople: async () => ({ host: "jira.example.org", ...(jiraName === undefined ? {} : { name: jiraName }), people: inJira }),
    async setJiraPerson(_project, person) {
      const found = inJira.find((p) => p.id === person || p.name.toLowerCase() === person?.toLowerCase());
      if (person !== null && !found) throw new ApiError("invalid_request", 400, `Nobody called ${person} has a ticket on jira.example.org yet. Write the name as it is shown there, or come back when a ticket is assigned to you.`);
      jiraName = found?.name ?? null;
      jiraFails = found?.id === "hubot";
      return { host: "jira.example.org", name: jiraName };
    },
    async connectJira() {
      jira = { host: "jira.example.org", project: "NOTE", url: HOME };
      return { jira };
    },
    async disconnectJira() {
      jira = null;
      jiraName = undefined;
    },
    me: async () => ({ login: ME, installations: [ME] }),
    async getProfile(login = ME) {
      const found = profiles().find((p) => p.login === login.toLowerCase());
      if (!found) throw missing("person");
      return found;
    },
    async listMerged() {
      const pulls = MERGED.map(([owner, repo, number, title, hours]) => ({ owner, repo, number, title, url: `https://github.com/${owner}/${repo}/pull/${number}`, mergedAt: at(hours) }));
      return { pulls, total: pulls.length };
    },
    async deleteAccount() {},
    addPhone: async () => ({ welcome: "not_needed" }),
    async removePhone() {},
    getChoices: async () => ({ ...choices }),
    setChoice: async (kind, on) => void (choices[kind] = on),
    async listNews({ unread }) {
      move();
      return { items: news.filter((n) => !unread || !n.read), unread: news.filter((n) => !n.read).length };
    },
    async markNews(mark) {
      const { as } = mark;
      const about = news.filter((n) =>
        "ids" in mark ? mark.ids.includes(n.id) : "runId" in mark ? n.runId === mark.runId : "teamId" in mark ? n.teamId === mark.teamId : "prId" in mark ? n.prId === mark.prId && !n.runId : Date.parse(n.at) <= Date.parse(mark.until),
      );
      for (const n of about) {
        if (as === "done") news.splice(news.indexOf(n), 1);
        else n.read = as === "read";
      }
    },
    setMuted: async (prId, muted) => void (find(pulls, prId, "pull request").muted = muted),
  };

  // Marking news changes nothing that a page shows.
  const READS = /^(list|get|find|me$|refresh$|markNews$)/;
  const answered = Object.entries(source).map(([name, method]) => [
    name,
    async (...args: unknown[]) => {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      const change = !READS.test(name);
      if (change) onWrite();
      // A copy, as from a server: the screens may not change the demo's own data.
      const answer = JSON.stringify(await (method as (...a: unknown[]) => Promise<unknown>)(...args));
      if (change) onWrite();
      return answer === undefined ? undefined : JSON.parse(answer);
    },
  ]);
  return Object.fromEntries(answered) as PrSource;
}
