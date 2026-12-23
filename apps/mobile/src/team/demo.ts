// The teams of the demo. They play what a real one does: a check that fails once and is fixed, then a review.
import type { AgentId } from "../agents.ts";
import type { RunAbout, RunReport, RunView } from "../inbox/types.ts";
import type { CheckResult, Helpers, TeamLine, TeamSource, TeamTask, TeamView } from "./team.ts";

/** What a run of a team ends with. */
export interface TeamOutcome {
  answer?: string;
  report?: RunReport;
  check?: CheckResult;
  /** Why it failed. */
  reason?: string;
}

export interface TeamRun extends TeamOutcome {
  id: string;
  team: string;
  prId: string;
  mode: "change" | "ask";
  agent: AgentId;
  instruction: string;
  follows?: string;
  /** Hours since it ended. Missing for one that starts now. */
  endedAgo?: number;
}

interface World {
  now: () => number;
  newId: () => string;
  /** Starts a run, or adds one that is over. */
  addRun: (run: TeamRun) => void;
  getRun: (id: string) => RunView;
  /** Whether a finished change or a run is in the way. */
  busy: (prId: string) => boolean;
  about: (prId: string) => RunAbout;
  discard: (runId: string) => void;
  forget: (team: string) => void;
  note: (kind: string, words: string, team: TeamLine, hours: number, read: boolean) => void;
  refuse: (code: "run_active" | "not_found", message: string) => Error;
}

interface Task extends Pick<TeamTask, "role" | "because" | "verdict" | "startedAt" | "endedAt"> {
  runId: string;
}

interface DemoTeam extends TeamLine {
  task: string;
  plan?: string;
  rounds: number;
  references?: number;
  runs: Task[];
}

const PLAN = `The bar above the list says how many notes are selected.

1. \`src/notes/SelectionBar.tsx\`: show the number of selected notes, "1 note" or "5 notes".
2. \`src/notes/useSelection.ts\`: give out the number, so the bar doesn't count by itself.
3. \`src/notes/SelectionBar.test.tsx\`: one test for one note, and one for several.

**To see that it works:** select three notes, and the bar says "3 notes".

**Open:** the task doesn't say what to show for none. I assume that the bar is hidden then, as it is now.`;

const FAILED = `FAIL src/notes/SelectionBar.test.tsx
  SelectionBar
    x says "1 note" for a single one (12 ms)

    Expected: "1 note"
    Received: "1 notes"

Tests: 1 failed, 214 passed, 215 total`;

const report = (summary: string, items: string[]): RunReport => ({ summary, items: items.map((text) => ({ status: "done", text })), tests: { result: "passed", note: "npm test" }, unsure: [] });
const MADE = report("The bar now says how many notes are selected.", ["Show the number in the bar", "Take it from useSelection", "Add two tests"]);
const FIXED = report("The bar now says how many notes are selected, also for a single one.", ["Show the number in the bar", "Say \"1 note\" for a single one", "Add two tests"]);
const GOOD = "I compared the change with the task and the plan. The number is right for one, several and all notes, and nothing else changed.\n\nI couldn't check how the bar looks on a small phone. (An example from the demo.)";

const LIMIT = "Gemini's free key has reached its limit for now. Wait a little, or use a key that you pay for.";

const isOver = ({ state }: TeamLine): boolean => state === "done" || state === "stopped";

export function demoTeams(world: World): { source: TeamSource; advance: () => void } {
  const teams: DemoTeam[] = [];
  const at = (hours = 0) => new Date(world.now() - hours * 3_600_000).toISOString();
  const find = (id: string): DemoTeam => {
    const team = teams.find((t) => t.id === id);
    if (!team) throw world.refuse("not_found", "This team isn't part of the demo.");
    return team;
  };
  const change = (team: DemoTeam, patch: Partial<DemoTeam>) => Object.assign(team, { updatedAt: at() }, patch);

  function work(team: DemoTeam, role: Task["role"], because?: Task["because"]): void {
    const id = `demo-run-${world.newId()}`;
    const made = team.runs.findLast((t) => t.role === "coder" && world.getRun(t.runId).state !== "failed")?.runId;
    const outcome: TeamOutcome =
      role === "planner" ? { answer: PLAN }
      : role === "reviewer" ? { answer: GOOD }
      : because ? { report: FIXED, check: { state: "passed" } }
      : { report: MADE, check: { state: "failed", output: FAILED } };
    world.addRun({
      id, team: team.id, prId: team.prId, mode: role === "coder" ? "change" : "ask", agent: team.helpers[role] ?? "claude", ...outcome,
      instruction: role === "reviewer" ? "Review the finished change before the user reads it." : because ? "Fix what the project's check found." : team.task,
      ...(made && role !== "planner" ? { follows: made } : {}),
    });
    const { because: _, problem: __, ...rest } = team;
    const next: DemoTeam = { ...rest, state: "working", role, ...(because ? { because } : {}), rounds: team.rounds + (because ? 1 : 0), updatedAt: at(), runs: [...team.runs, { role, runId: id, startedAt: at(), ...(because ? { because } : {}) }] };
    teams[teams.indexOf(team)] = next;
  }

  /** What follows once the current run has ended. */
  function step(team: DemoTeam): void {
    const task = team.runs.at(-1)!;
    const run = world.getRun(task.runId);
    if (run.state === "queued" || run.state === "running") return;
    task.endedAt = at();
    if (run.state === "discarded") return void change(team, { state: "stopped", why: "discarded" });
    if (task.role === "planner") {
      change(team, { state: "plan", plan: run.answer });
      return world.note("team_plan", "Your team has a plan for you to read", team, 0, false);
    }
    if (task.role === "coder" && run.check?.state === "failed") return work(team, "coder", "check");
    if (task.role === "coder" && team.helpers.reviewer) return work(team, "reviewer");
    if (task.role === "reviewer") task.verdict = { ready: true, points: [] };
    change(team, { state: "done", why: "ready" });
    world.note("team_done", "Your team is done", team, 0, false);
  }
  const advance = () => [...teams].forEach((team) => team.state === "working" && step(team));

  const line = ({ task: _, plan: __, rounds: ___, runs: ____, references: _____, ...rest }: DemoTeam): TeamLine => rest;
  function view(id: string): TeamView {
    const { runs, ...team } = find(id);
    const tasks = runs.map(({ runId, role, ...task }): TeamTask => {
      const { state, answer, report, check, stages, reason } = world.getRun(runId);
      return {
        ...task, role, runId, agent: team.helpers[role] ?? "claude",
        state: state === "queued" || state === "running" ? "working" : state === "failed" ? "failed" : state === "discarded" ? "stopped" : "done",
        ...(answer ? { said: answer } : {}), ...(report ? { report } : {}), ...(check ? { check } : {}), ...(stages ? { stages } : {}), ...(reason ? { reason } : {}),
      };
    });
    const made = runs.filter((t) => t.role === "coder").map((t) => world.getRun(t.runId)).findLast((run) => run.stagedSha !== undefined);
    // What the user did with the change on its own page.
    const why = team.why && made?.state === "confirmed" ? "pushed" : team.why;
    return { ...team, ...(why ? { why } : {}), maxRounds: 2, tasks, ...(made ? { change: { runId: made.id, state: made.state, ...(made.branch ? { branch: made.branch } : {}) } } : {}) };
  }

  function begin(id: string, prId: string, task: string, helpers: Helpers, hours: number, more: Partial<DemoTeam>): DemoTeam {
    const team: DemoTeam = { id, prId, about: world.about(prId), state: "working", role: helpers.planner ? "planner" : "coder", helpers, asked: task.slice(0, 300), task, rounds: 0, runs: [], createdAt: at(hours), updatedAt: at(hours), ...more };
    teams.unshift(team);
    return team;
  }
  /** One that worked before the demo was opened. `runs`: who did what, from how many hours ago until when. */
  function earlier(id: string, prId: string, task: string, helpers: Helpers, more: Partial<DemoTeam>, runs: (TeamOutcome & Pick<Task, "role" | "because" | "verdict"> & { from: number; to: number; asked?: string })[]): void {
    const team = begin(id, prId, task, helpers, runs[0].from, more);
    for (const { role, because, verdict, from, to, asked = task, ...outcome } of runs) {
      const runId = `demo-run-${world.newId()}`;
      const made = team.runs.findLast((t) => t.role === "coder")?.runId;
      world.addRun({ id: runId, team: id, prId, mode: role === "coder" ? "change" : "ask", agent: helpers[role] ?? "claude", instruction: asked, endedAgo: to, ...outcome, ...(made && role !== "planner" ? { follows: made } : {}) });
      team.runs.push({ role, runId, startedAt: at(from), endedAt: at(to), ...(because ? { because } : {}), ...(verdict ? { verdict } : {}) });
    }
    change(team, { updatedAt: at(runs.at(-1)!.to), role: runs.at(-1)!.role });
  }

  const mixed: Helpers = { planner: "claude", coder: "codex", reviewer: "gemini" };
  const themeReport = report("The date picker follows the dark theme.", ["Use the theme's colours", "Keep the chosen day readable"]);
  earlier("demo-team-open", "demo-d", "Make the date picker follow the dark theme, as the maintainer asked.", { ...mixed, planner: null }, { state: "done", why: "open", rounds: 2 }, [
    { role: "coder", from: 9, to: 8.9, report: themeReport, check: { state: "passed" } },
    { role: "reviewer", from: 8.9, to: 8.8, asked: "Review the finished change before the user reads it.", answer: "The colours are right, but two places still use white.", verdict: { ready: false, points: ["src/date/Header.tsx: the arrows are white on white.", "src/date/Day.tsx: a day that can't be chosen can't be read."] } },
    { role: "coder", because: "review", from: 8.8, to: 8.7, asked: "Fix what the review found.", report: themeReport, check: { state: "passed" } },
    { role: "reviewer", from: 8.7, to: 8.6, asked: "Review the finished change before the user reads it.", answer: "The arrows are fixed. The days are better, but not readable enough yet.", verdict: { ready: false, points: ["src/date/Day.tsx: a day that can't be chosen has too little contrast."] } },
    { role: "coder", because: "review", from: 8.6, to: 8.5, asked: "Fix what the review found.", report: themeReport, check: { state: "passed" } },
    { role: "reviewer", from: 8.5, to: 8.4, asked: "Review the finished change before the user reads it.", answer: "Everything I named before is fixed. While reading I found one more place.\n\nI couldn't check how it looks on a phone. (An example from the demo.)", verdict: { ready: false, points: ["src/date/Today.tsx: the ring around today is black, so it can't be seen in the dark."] } },
  ]);
  earlier("demo-team-stuck", "demo-c", "Return focus to the button that opened the dialog.", { planner: null, coder: "gemini", reviewer: null }, { state: "paused", problem: { code: "failed", message: LIMIT } }, [
    { role: "coder", from: 3.1, to: 3, reason: LIMIT },
  ]);
  earlier("demo-team-plan", "demo-i211", "Say how many notes are selected.", mixed, { state: "plan", plan: PLAN }, [{ role: "planner", from: 0.2, to: 0.15, answer: PLAN }]);
  world.note("team_done", "Your team is done", find("demo-team-open"), 8.4, true);
  world.note("team_stuck", "Your team can't go on without you", find("demo-team-stuck"), 3, true);
  world.note("team_plan", "Your team has a plan for you to read", find("demo-team-plan"), 0.15, false);

  return {
    advance,
    source: {
      async startTeam({ prId, issueId, instruction, requestKey, helpers, references = [] }) {
        advance();
        const [id, workId] = [`demo-team-${requestKey}`, (issueId ?? prId)!];
        if (teams.some((t) => t.id === id)) return view(id);
        if (world.busy(workId) || teams.some((t) => t.prId === workId && !isOver(t))) throw world.refuse("run_active", "Something is already waiting or working here. Finish that first.");
        const team = begin(id, workId, instruction, helpers, 0, references.length > 0 ? { references: references.length } : {});
        work(team, team.role);
        return view(id);
      },
      async getTeam(id) {
        advance();
        return view(id);
      },
      async listTeams() {
        advance();
        return [...teams].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).map(line);
      },
      async approveTeam(id, plan) {
        const team = find(id);
        if (team.state === "plan") work(change(team, { plan: plan ?? team.plan }), "coder");
        return view(id);
      },
      async stopTeam(id) {
        advance();
        const team = find(id);
        if (!isOver(team)) {
          const task = team.runs.at(-1)!;
          if (["queued", "running"].includes(world.getRun(task.runId).state)) world.discard(task.runId);
          task.endedAt ??= at();
          const { problem: _, ...rest } = team;
          teams[teams.indexOf(team)] = { ...rest, state: "stopped", why: "user", updatedAt: at() };
        }
        return view(id);
      },
      async retryTeam(id) {
        const team = find(id);
        if (team.state === "paused") work(team, team.role);
        return view(id);
      },
      async deleteTeam(id) {
        const team = find(id);
        if (view(id).change?.state === "staged" || !isOver(team)) throw world.refuse("run_active", "The change of this team is still waiting for you. Push or discard it first.");
        teams.splice(teams.indexOf(team), 1);
        world.forget(id);
      },
    },
  };
}
