// A team of AI helpers on one task: what the server says about it, and how the app words it.
// The types are copied from docs/API.md section 3.
import { type AgentId, AGENTS, agentOf, readAgent, setupFor } from "../agents.ts";
import { type Chat, chatsOf, titleOf } from "../inbox/chats.ts";
import { reportLines, whereOf } from "../inbox/history.ts";
import { plainText } from "../inbox/logic.ts";
import type { HistoryFilter, RunAbout, RunLine, RunReport, RunStage, RunView, SetupReport } from "../inbox/types.ts";

/** The Tester is not one of them: it is a machine, and works as a part of the Coder's run. */
export type HelperRole = "planner" | "coder" | "reviewer";

/** Null for a helper that is left out. */
export interface Helpers {
  planner: AgentId | null;
  coder: AgentId;
  reviewer: AgentId | null;
}

/** What the project's own check said about a change: a machine's result, not an AI's word. */
export interface CheckResult {
  state: "passed" | "failed" | "not-run";
  /** It failed before the change as well. */
  older?: boolean;
  reason?: "too-long" | "not-installed" | "unknown";
  /** The last lines it printed. */
  output?: string;
}

export type TeamState = "working" | "plan" | "paused" | "done" | "stopped";
/** "open": its rounds of fixes are used up and something is left. "unclear": the review had no verdict. */
export type Why = "ready" | "open" | "unclear" | "pushed" | "discarded" | "taken" | "user";

/** A team in a list. */
export interface TeamLine {
  id: string;
  /** For an issue, the issue's. */
  prId: string;
  about: RunAbout;
  state: TeamState;
  /** Why it ended. */
  why?: Why;
  /** Why it is paused. */
  problem?: { code: string; message: string };
  /** Who works now, or did last. */
  role: HelperRole;
  /** Set on a round of fixes. */
  because?: "check" | "review";
  helpers: Helpers;
  /** The start of what the user asked. */
  asked: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeamTask {
  role: HelperRole;
  agent: AgentId;
  because?: "check" | "review";
  state: "working" | "done" | "failed" | "stopped";
  /** Missing until its run could be started. */
  runId?: string;
  startedAt: string;
  endedAt?: string;
  /** What the Planner or the Reviewer said, as Markdown. */
  said?: string;
  /** What the Coder said. */
  report?: RunReport;
  /** What the Tester found on the Coder's change. */
  check?: CheckResult;
  verdict?: { ready: boolean; points: string[] };
  reason?: string;
  stages?: RunStage[];
}

export interface TeamView extends TeamLine {
  task: string;
  plan?: string;
  /** Rounds of fixes used, and how many there are. */
  rounds: number;
  maxRounds: number;
  references?: number;
  /** In order. The last one is the current one. */
  tasks: TeamTask[];
  /** The newest change, whatever became of it. */
  change?: { runId: string; state: RunView["state"]; branch?: string };
}

export interface TeamStart {
  prId?: string;
  issueId?: string;
  instruction: string;
  /** Reused on a retry, so a team is never started twice. */
  requestKey: string;
  helpers: Helpers;
  references?: string[];
  includeFailures?: boolean;
}

export interface TeamSource {
  startTeam(start: TeamStart): Promise<TeamView>;
  /** Also moves it on, when its current run has ended. */
  getTeam(id: string): Promise<TeamView>;
  /** The last changed first. Empty from an older backend. */
  listTeams(): Promise<TeamLine[]>;
  /** With the plan as the user changed it, or as it is. */
  approveTeam(id: string, plan?: string): Promise<TeamView>;
  stopTeam(id: string): Promise<TeamView>;
  /** Goes on after a problem. */
  retryTeam(id: string): Promise<TeamView>;
  /** Forgets a team that is over. Nothing changes on GitHub. */
  deleteTeam(id: string): Promise<void>;
}

// ---- Who does what ----

/** Everyone the user sees, in the order they work in. */
export const PARTS = ["planner", "coder", "tester", "reviewer"] as const;
export type Part = (typeof PARTS)[number];

export const PART_NAME: Record<Part, string> = { planner: "Planner", coder: "Coder", tester: "Tester", reviewer: "Reviewer" };
export const PART_JOB: Record<Part, string> = {
  planner: "Reads the task and the code, and writes a short plan. You approve it first.",
  coder: "Makes the change, following the plan.",
  tester: "Runs the project's own check on the change. A machine, not an AI.",
  reviewer: "Reads the finished change and says what should be fixed.",
};

/** After this many rounds of fixes, for the check and the review together, a team stops. */
const MAX_ROUNDS = 2;
/** The longest plan the server takes. */
export const MAX_PLAN = 6_000;
/** The first workflow version with a Tester. */
const TAKES_TEAM = 10;

/** How many runs of the user's limits a team uses, at least and at most. */
export function runsNeeded({ planner, reviewer }: Helpers): { least: number; most: number } {
  const plan = planner ? 1 : 0;
  const each = reviewer ? 2 : 1;
  return { least: plan + each, most: plan + each * (1 + MAX_ROUNDS) };
}

const agentsOf = ({ planner, coder, reviewer }: Helpers): AgentId[] => [...new Set([planner, coder, reviewer].filter((a) => a !== null))];

/** "Uses 3 to 7 runs of your Claude limits." */
export function costNote(helpers: Helpers): string {
  const { least, most } = runsNeeded(helpers);
  const agents = agentsOf(helpers);
  return agents.length === 1
    ? `Uses ${least} to ${most} runs of your ${AGENTS[agents[0]].limits}.`
    : `Uses ${least} to ${most} runs, shared by ${agents.map((a) => AGENTS[a].name).join(" and ").replace(/ and (?=.* and )/, ", ")}.`;
}

/** What the phone remembers for the next start. */
export interface TeamPick {
  team: boolean;
  /** Null until the user chose: then the AI they use does everything. */
  helpers: Helpers | null;
}

export const NO_PICK: TeamPick = { team: false, helpers: null };

export function readPick(stored: string | null): TeamPick {
  try {
    const { team, helpers } = JSON.parse(stored ?? "null") as { team?: unknown; helpers?: Record<string, string | null> | null };
    const coder = readAgent(helpers?.coder ?? null);
    return { team: team === true, helpers: helpers && coder ? { planner: readAgent(helpers.planner ?? null), coder, reviewer: readAgent(helpers.reviewer ?? null) } : null };
  } catch {
    return NO_PICK;
  }
}

export const canHelp = (setup: SetupReport | undefined, agent: AgentId): boolean => setup !== undefined && setupFor(setup, agent).ready;

/** The user's choice as far as it works here: the AI they use takes the place of one without a key in this fork. */
export function helpersHere({ helpers }: TeamPick, chosen: AgentId, setup: SetupReport | undefined): Helpers {
  if (!helpers) return { planner: chosen, coder: chosen, reviewer: chosen };
  const here = (agent: AgentId): AgentId => (!setup || canHelp(setup, agent) ? agent : chosen);
  return { planner: helpers.planner && here(helpers.planner), coder: here(helpers.coder), reviewer: helpers.reviewer && here(helpers.reviewer) };
}

/** Whether the workflow in this fork has a Tester. */
export const takesTeam = (setup: SetupReport | undefined): boolean => (setup?.version ?? 0) >= TAKES_TEAM;

// ---- What happens ----

/** What one of them did or is doing, as its card shows it. */
export interface Turn {
  key: string;
  part: Part;
  /** Missing for the Tester. */
  agent?: AgentId;
  state: "working" | "done" | "failed" | "stopped";
  /** What it does or did. */
  label: string;
  /** Smaller, under that: the step it is at. */
  step?: string;
  startedAt?: string;
  endedAt?: string;
  task: TeamTask;
}

/** As the workflow's live progress calls the Tester's part. */
const TESTING = "Running the project's check";

/** Whether the change broke the project's check. One that failed before says nothing about it. */
const broke = (check: CheckResult | undefined): boolean => check?.state === "failed" && !check.older;

export function checkLabel({ state, older, reason }: CheckResult): string {
  if (state === "passed") return "The project's check passed";
  if (state === "failed") return older ? "The check failed, as it did before this change" : "The project's check failed";
  return reason === "too-long" ? "The check took too long and was stopped" : reason === "not-installed" ? "The project could not be installed, so nothing was checked" : "The project's check could not run";
}

const things = (count: number): string => (count === 1 ? "one thing" : `${count} things`);

function coderLabel(because: TeamTask["because"], state: TeamTask["state"]): string {
  const found = because && `what the ${because} found`;
  if (state === "working") return found ? `Fixing ${found}` : "Making the change";
  if (state === "done") return found ? `Fixed ${found}` : "Made the change";
  return state === "failed" ? "Could not finish" : "Stopped";
}

function labelOf({ role, because, state, verdict }: TeamTask): string {
  if (role === "coder") return coderLabel(because, state);
  if (state === "failed") return "Could not finish";
  if (state === "stopped") return "Stopped";
  if (role === "planner") return state === "working" ? "Writing a plan" : "Wrote a plan";
  if (state === "working") return "Reading the change";
  return !verdict ? "Gave no clear verdict" : verdict.ready ? "Found nothing to fix" : `Wants ${things(verdict.points.length)} fixed`;
}

/** Everything that happened, in order. The Tester's part of a run is a turn of its own. */
export function turnsOf({ tasks }: Pick<TeamView, "tasks">): Turn[] {
  return tasks.flatMap((task, i): Turn[] => {
    const { role, agent, state, startedAt, endedAt, check, stages } = task;
    const running = stages?.find((s) => s.state === "running");
    const testing = state === "working" && running?.label === TESTING;
    const own: Turn = {
      key: `${i}`, part: role, agent, task, startedAt,
      ...(testing ? { state: "done", label: coderLabel(task.because, "done"), endedAt: running.startedAt } : { state, label: labelOf(task), endedAt, ...(state === "working" ? { step: running?.label ?? "Getting started" } : {}) }),
    };
    if (testing) return [own, { key: `${i}t`, part: "tester", task, state: "working", label: "Running the project's check", startedAt: running.startedAt }];
    return check && state !== "failed" ? [own, { key: `${i}t`, part: "tester", task, state: broke(check) ? "failed" : "done", label: checkLabel(check) }] : [own];
  });
}

/** The plan as the user must see it before they approve it: nothing in it may be hidden, so it is not read as Markdown. */
export const planText = (plan: string): string => plan.replace(/\*\*|`/g, "").replace(/^#{1,6} +/gm, "");

/** What one of them said, as plain text. Empty while there is nothing. */
export function saidBy({ part, task }: Pick<Turn, "part" | "task">): string {
  if (part === "tester") return "";
  if (task.report) return reportLines(task.report).map(plainText).filter(Boolean).join("\n\n");
  if (part === "planner") return planText(task.said ?? "");
  return [(task.verdict?.points ?? []).map((point) => `• ${plainText(point)}`).join("\n"), plainText(task.said ?? "")].filter(Boolean).join("\n\n");
}

/** "1:05", or null while it isn't known. */
export function tookOf({ startedAt, endedAt }: Pick<Turn, "startedAt" | "endedAt">): string | null {
  const seconds = Math.round((Date.parse(endedAt ?? "") - Date.parse(startedAt ?? "")) / 1000);
  return seconds >= 0 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : null;
}

export interface TrackStop {
  part: Part;
  agent?: AgentId;
  /** "left": it was left out or never had a turn, and the team is over. */
  state: Turn["state"] | "waiting" | "left";
}

/** The four of them at a glance. After a fix, those that come next wait for their turn again. */
export function trackOf(team: Pick<TeamView, "tasks" | "helpers" | "state">): TrackStop[] {
  const turns = turnsOf(team);
  const over = team.state === "done" || team.state === "stopped";
  const at = PARTS.indexOf(turns.at(-1)?.part ?? "planner");
  return PARTS.filter((part) => part === "tester" || team.helpers[part] !== null).map((part) => {
    const last = turns.findLast((t) => t.part === part);
    const agent = part === "tester" ? undefined : (team.helpers[part] ?? undefined);
    const state = last && (over || PARTS.indexOf(part) <= at) ? last.state : over ? "left" : "waiting";
    return { part, ...(agent ? { agent } : {}), state };
  });
}

/** Who is at work, for the colour of the page. The Tester has none, so it is the Coder's. */
export const atWork = (team: Pick<TeamLine, "role" | "helpers">): AgentId => team.helpers[team.role] ?? team.helpers.coder;

const DOING: Record<HelperRole, string> = { planner: "is writing a plan", coder: "is making the change", reviewer: "is reading the change" };

/** Where a team stands, in one line. */
export function teamLabel({ state, why, role, because }: Pick<TeamLine, "state" | "why" | "role" | "because">): string {
  if (state === "plan") return "The plan is ready for you";
  if (state === "paused") return "The team can't go on without you";
  if (state === "working") return because && role === "coder" ? `The Coder is fixing what the ${because} found` : `The ${PART_NAME[role]} ${DOING[role]}`;
  if (why === "pushed") return "You pushed the change";
  if (why === "discarded") return "You discarded the change";
  if (why === "taken") return "You went on with it yourself";
  if (why === "user") return "You stopped the team";
  return why === "open" ? "Done, with something left open" : why === "unclear" ? "Done, but the review is unclear" : "The change is ready to read";
}

/** What the last check and the last review said, for the end. */
export function resultOf(team: Pick<TeamView, "tasks">): { check?: CheckResult; verdict?: TeamTask["verdict"]; reviewed: boolean } {
  const made = team.tasks.findLastIndex((t) => t.role === "coder" && t.state === "done");
  // A review of an earlier version of the change says nothing about this one.
  const review = team.tasks.slice(made + 1).findLast((t) => t.role === "reviewer" && t.state === "done");
  const { check } = team.tasks[made] ?? {};
  return { ...(check ? { check } : {}), ...(review?.verdict ? { verdict: review.verdict } : {}), reviewed: review !== undefined };
}

/** Under the headline, once it needs the user or is over. */
export function teamNote(team: TeamView): string {
  const { state, why, problem, change, maxRounds, helpers } = team;
  if (state === "working") return "You can leave this page. PRPocket tells you when the team needs you.";
  if (state === "plan") return "Read it before anyone writes code. You can change it, too.";
  if (state === "paused") return problem?.message ?? "Something went wrong.";
  const waits = change?.state === "staged";
  if (why === "pushed" || why === "taken") return "The team is over.";
  if (why === "discarded") return "The team is over, and nothing was pushed.";
  if (why === "user") return waits ? "What was finished by then is kept. Read it, then push or discard it." : "Nothing was pushed.";
  if (why === "open") return `The team used its ${maxRounds} rounds of fixes. What is left is below, so read it before you push.`;
  if (why === "unclear") return "The Reviewer didn't say clearly whether the change is ready. Read what it wrote before you push.";
  const { check } = resultOf(team);
  const tested = check?.state === "passed" ? "The project's check passed" : check ? "The project's check says nothing certain" : "";
  const read = helpers.reviewer ? "the Reviewer found nothing to fix" : "";
  const said = [tested, read].filter(Boolean).join(check?.state === "passed" ? " and " : ", but ");
  return `${said ? `${said[0].toUpperCase()}${said.slice(1)}. ` : ""}Nothing is pushed until you do it.`;
}

// ---- Next to the other chats ----

export const isOver = ({ state }: Pick<TeamLine, "state">): boolean => state === "done" || state === "stopped";

/** What waits for the user: a plan, a problem, or a finished change. */
export const needsUser = (team: TeamLine, waiting: readonly RunLine[]): boolean =>
  team.state === "plan" || team.state === "paused" || (isOver(team) && waiting.some((run) => run.team === team.id));

/** The team to show on the page of its pull request or issue, if there is one the user should know about. */
export const teamOn = (teams: readonly TeamLine[], workId: string, run: Pick<RunView, "team" | "state"> | null | undefined): TeamLine | undefined =>
  teams.find((team) => team.prId === workId && (!isOver(team) || (run?.team === team.id && run.state === "staged")));

/** One line of the AI's tab. */
export type Entry = { key: string; at: string; chat: Chat; team?: undefined } | { key: string; at: string; team: TeamLine; chat?: undefined };

interface Lists {
  waiting: readonly RunLine[];
  working: readonly RunLine[];
  items: readonly RunLine[];
  /** There are older runs that aren't loaded. */
  more: boolean;
  filter: HistoryFilter | null;
}

const entryOf = (team: TeamLine): Entry => ({ key: team.id, at: team.createdAt, team });

/** Runs without those of a team that has a line of its own. */
export const withoutTeams = <Run extends Pick<RunLine, "team">>(runs: readonly Run[], teams: readonly TeamLine[]): Run[] => runs.filter((run) => !teams.some((team) => team.id === run.team));

/** Chats and teams together: a team is one line, whatever number of runs it took. */
export function entriesOf({ waiting, working, items, more, filter }: Lists, teams: readonly TeamLine[]): { waits: Entry[]; works: Entry[]; ended: Entry[] } {
  const [waits, works, ended] = chatsOf([waiting, working, items].map((runs) => withoutTeams(runs, teams))).map((chats) => chats.map((chat): Entry => ({ key: chat.last.id, at: chat.last.createdAt, chat })));
  const needing = teams.filter((team) => needsUser(team, waiting));
  const last = items.at(-1);
  // Older ones wait until the list has come that far. A team is always about a change.
  const over = filter === "questions" ? [] : teams.filter((team) => isOver(team) && !needing.includes(team) && !(more && last && Date.parse(team.createdAt) < Date.parse(last.createdAt)));
  return {
    waits: [...needing.map(entryOf), ...waits],
    works: [...teams.filter((team) => team.state === "working").map(entryOf), ...works],
    ended: [...ended, ...over.map(entryOf)].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
  };
}

/** What the user asked, for a title. */
export const teamTitle = ({ asked }: Pick<TeamLine, "asked">): string => titleOf(asked);

export function matchesTeam(team: TeamLine, query: string): boolean {
  const searched = [team.asked, team.about.title, team.about.owner, whereOf(team), teamLabel(team), "team", ...agentsOf(team.helpers).map((agent) => agentOf({ agent }).name)].join(" ").toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((part) => searched.includes(part));
}
