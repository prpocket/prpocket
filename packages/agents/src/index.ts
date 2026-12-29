import { type AgentId, AGENTS } from "./agents.ts";
import { CHECK_TITLE, type CheckResult, readCheck } from "./check.ts";
import { sayReport } from "./report.ts";
import { failureReason, type JobStep } from "./stages.ts";

/** Identifies a pull request in the upstream project. */
export interface PrRef {
  owner: string;
  repo: string;
  number: number;
}

/** The branch a PR is opened from. For most contributors this is in their fork. */
export interface HeadRef {
  owner: string;
  repo: string;
  branch: string;
}

export interface AgentTask {
  pr: PrRef;
  head: HeadRef;
  instruction: string;
  /** "ask" answers a question and changes nothing. */
  mode?: RunMode;
  /** Work to continue from, when it is not on the PR branch yet. */
  start?: { branch: string; sha: string };
  /** Leaves the model to the agent when missing. */
  model?: RunModel;
  /** How many pictures the backend holds for this run. */
  references?: number;
  /** Also runs the project's own check on the finished change. */
  check?: boolean;
}

export type RunMode = "change" | "ask";
/** The workflow turns these into model names. */
export type RunModel = "faster" | "stronger";

/** Plain data, so it can be stored and checked later. */
export interface RunHandle {
  adapter: string;
  /** Missing for Claude. */
  agent?: AgentId;
  runId: string;
  head: HeadRef;
  /** Commit the PR branch was on before the agent started. */
  beforeSha: string;
  /** Branch the agent works on. Absent when the agent pushes to the PR branch itself. */
  stagingBranch?: string;
  /** Commit the agent started from, when that was not `beforeSha`. */
  startSha?: string;
  mode?: RunMode;
  /** The project's own check runs after the agent. */
  check?: true;
  /** Someone else's PR that was only read, as owner/repo#number. `beforeSha` is the commit read. */
  pull?: string;
  /** The issue being solved, as owner/repo#number (or owner/repo KEY-12 for a ticket), when there is no PR yet. */
  issue?: string;
  url?: string;
}

export type RunStatus =
  | { state: "queued" | "running" | "unknown"; url?: string; steps?: JobStep[] }
  /** The agent's commit is on the staging branch. The PR has not moved yet. */
  | { state: "staged"; commitSha: string; note?: string; check?: CheckResult; url?: string }
  /** A question was answered. Nothing changed. */
  | { state: "answered"; note: string; url?: string }
  | { state: "failed"; reason: string; url?: string; steps?: JobStep[] };

/** One implementation per way of reaching an AI agent. */
export interface AgentAdapter {
  readonly name: string;
  dispatch(task: AgentTask): Promise<RunHandle>;
  status(run: RunHandle): Promise<RunStatus>;
  /** Moves the PR branch to the commit the user reviewed. Only for adapters that stage. */
  confirm?(run: RunHandle, reviewedSha: string): Promise<{ commitSha: string }>;
}

export interface WorkflowRun {
  id: number;
  status: "queued" | "in_progress" | "completed";
  conclusion: string | null;
  url: string;
}

/** The GitHub calls adapters need. Injected so they can be tested offline. */
export interface GitHubClient {
  getDefaultBranch(owner: string, repo: string): Promise<string>;
  /** Null when the branch does not exist. */
  getBranchSha(head: HeadRef): Promise<string | null>;
  /**
   * Moves a branch forward to `sha`, as the signed-in user. Must never force:
   * GitHub then refuses unless `sha` descends from the current tip.
   */
  fastForwardBranch(head: HeadRef, sha: string): Promise<void>;
  /** Makes one commit by the signed-in user, on top of `base`, with exactly the files of `staged`. */
  commitAsUser(head: HeadRef, base: string, staged: string): Promise<string>;
  postComment(pr: PrRef, body: string): Promise<{ id: string; url: string }>;
  startWorkflow(request: {
    owner: string;
    repo: string;
    workflow: string;
    ref: string;
    inputs: Record<string, string>;
  }): Promise<void>;
  /** Finds a run by its exact title, or null if GitHub has not listed it yet. */
  findWorkflowRun(query: {
    owner: string;
    repo: string;
    workflow: string;
    title: string;
    /** When it was started, to find one that is not among the newest. */
    around?: string;
  }): Promise<WorkflowRun | null>;
  /** Stops a run. One that is already over stays as it is. */
  cancelRun(owner: string, repo: string, runId: number): Promise<void>;
  /** The steps of a run's job so far. Empty until a machine picks it up. */
  getRunSteps(owner: string, repo: string, runId: number): Promise<JobStep[]>;
  /** What the agent said at the end of a run, or null when it left nothing. Another title finds another message. */
  getRunNote(owner: string, repo: string, runId: number, title?: string): Promise<string | null>;
  /** The error a failed run left on GitHub, or null when it left none. */
  getRunError(owner: string, repo: string, runId: number): Promise<string | null>;
}

/** Must match templates/prpocket-fix.yml. */
export const FIX_WORKFLOW = "prpocket-fix.yml";
export const runTitle = (requestId: string): string => `PRPocket ${requestId}`;
export const stagingBranchFor = (requestId: string): string => `prpocket/fix-${requestId}`;

/** Goes with a question that has pictures. The workflow's own words are about code, and not every picture is. */
const ABOUT_PICTURES = `

If the pictures alone answer this question, answer it in one to three sentences and stop there. Then don't look at the code,
and don't list what you checked or couldn't confirm. Never mention the folder or the file names of the pictures.`;

/** Goes with a question to Codex or Gemini. A light model skips the file and takes all the code it sees for what changed. */
const ABOUT_CHANGES = `

If this asks what the branch or the pull request changes or does, open .prpocket/changes.diff first. Only what is in that file
was changed. Everything else was there before, so don't say it was added or changed.`;

/** Goes with a change by Gemini. Its CLI refuses these by itself, and the model would try them again and again. */
const ABOUT_LIMITS = `

Two limits here. If this names a command to check your change, run it exactly as written and nothing else: with a pipe, a
redirect, cd or a second command it is refused. If it is stopped because it printed nothing for minutes, don't run it again, and
report TESTS: not run. And build files can't be edited: package.json, lock files, pom.xml, Gradle files, Makefile, Dockerfile and
the like. If the task needs that, don't work around it: do the rest, and give the exact edit under NOT DONE.`;

/**
 * Gemini's CLI takes "@Test" for a file to attach: it searches one with that in its name, and puts its path in place of the word.
 * A backslash stops that, and stays in the text.
 */
function withoutAttaching(text: string): string {
  const escaped = text.replace(/(?<!\\)@(?=\S)/g, "\\@");
  return escaped === text ? text : `${escaped}\n\nWhere this says "\\@", read a plain "@".`;
}

function cleanInstruction(instruction: string): string {
  const trimmed = instruction.trim();
  if (!trimmed) throw new Error("instruction must not be empty");
  return trimmed;
}

/**
 * Default adapter. Starts the fix workflow in the contributor's own fork, so
 * the upstream project needs no setup and sees no extra comments. The agent
 * commits to a staging branch; the PR moves only when the user confirms.
 * (A push by a bot to the PR itself leaves the project's checks
 * waiting for approval. A push by the user does not.)
 */
export class WorkflowAdapter implements AgentAdapter {
  readonly name: string;
  private readonly github: GitHubClient;
  private readonly newId: () => string;
  private readonly agent: AgentId;

  constructor(github: GitHubClient, newId: () => string, agent: AgentId = "claude") {
    this.github = github;
    this.newId = newId;
    this.agent = agent;
    this.name = `${agent}-workflow`;
  }

  /** Older copies of the workflow don't know this input, and always run Claude. */
  private get chosen(): { agent?: AgentId } {
    return this.agent === "claude" ? {} : { agent: this.agent };
  }

  /** What the agent is told, with what this one needs to know. */
  private told(text: string, mode: RunMode, pictures = false): string {
    const own = this.agent === "gemini" ? withoutAttaching(text) : text;
    if (mode === "ask") return own + (this.chosen.agent ? ABOUT_CHANGES : "") + (pictures ? ABOUT_PICTURES : "");
    return this.agent === "gemini" ? own + ABOUT_LIMITS : own;
  }

  async dispatch({ head, instruction, mode = "change", start, model, references, check = false }: AgentTask): Promise<RunHandle> {
    if (check && mode === "ask") throw new Error("a question has no change to check");
    const text = cleanInstruction(instruction);
    const { owner, repo, branch } = head;
    const defaultBranch = await this.github.getDefaultBranch(owner, repo);
    if (branch === defaultBranch) {
      throw new Error(`refusing to run an agent on the default branch (${branch})`);
    }
    // Read before starting, so a later change can be detected.
    const beforeSha = await this.github.getBranchSha(head);
    if (!beforeSha) throw new Error(`branch ${branch} does not exist in ${owner}/${repo}`);
    const runId = this.newId();
    await this.start({
      owner,
      repo,
      workflow: FIX_WORKFLOW,
      ref: defaultBranch,
      // GitHub refuses inputs a workflow doesn't know, so older copies only get the first three.
      inputs: {
        branch,
        instruction: this.told(text, mode, Boolean(references)),
        request_id: runId,
        ...(mode === "ask" ? { mode } : check ? { mode: "checked" } : {}),
        ...(start ? { start: start.branch } : {}),
        ...(model ? { model } : {}),
        ...this.chosen,
        ...(references ? { references: String(references) } : {}),
      },
    });
    return {
      adapter: this.name,
      ...this.chosen,
      runId,
      head,
      beforeSha,
      ...(mode === "ask" ? { mode } : { stagingBranch: stagingBranchFor(runId) }),
      ...(start ? { startSha: start.sha } : {}),
      ...(check ? { check } : {}),
    };
  }

  /** Answers a question about someone else's PR. Runs in `home`, a repository of the user, and can write nowhere. */
  async read({ pr, home, sha, instruction, model }: { pr: PrRef; home: { owner: string; repo: string }; sha: string; instruction: string; model?: RunModel }): Promise<RunHandle> {
    const text = cleanInstruction(instruction);
    const branch = await this.github.getDefaultBranch(home.owner, home.repo);
    const runId = this.newId();
    const pull = `${pr.owner}/${pr.repo}#${pr.number}`;
    await this.start({
      ...home,
      workflow: FIX_WORKFLOW,
      ref: branch,
      // `branch` is required, but only names the queue here.
      inputs: { branch: pull, instruction: this.agent === "gemini" ? withoutAttaching(text) : text, request_id: runId, mode: "ask", pull, commit: sha, ...(model ? { model } : {}), ...this.chosen },
    });
    return { adapter: this.name, ...this.chosen, runId, head: { ...home, branch }, beforeSha: sha, mode: "ask", pull };
  }

  /**
   * When GitHub gave no answer, the run may have started all the same. It is followed like any
   * other, because calling it refused would make the user start it twice.
   */
  private async start(request: Parameters<GitHubClient["startWorkflow"]>[0]): Promise<void> {
    try {
      await this.github.startWorkflow(request);
    } catch (error) {
      if ((error as { status?: unknown } | null)?.status !== 0) throw error;
    }
  }

  /** `startedAt` is for a run that is not new any more: many others may have run since. */
  async status(run: RunHandle, startedAt?: string): Promise<RunStatus> {
    const { head } = run;
    const { name } = AGENTS[run.agent ?? "claude"];
    const found = await this.github.findWorkflowRun({
      owner: head.owner,
      repo: head.repo,
      workflow: FIX_WORKFLOW,
      title: runTitle(run.runId),
      ...(startedAt ? { around: startedAt } : {}),
    });
    if (!found) return { state: "queued" };
    const { url } = found;
    if (found.status !== "completed") {
      const steps = await this.github.getRunSteps(head.owner, head.repo, found.id);
      // Between two jobs GitHub calls the whole run queued again, although the agent has long done its work.
      const begun = found.status === "in_progress" || steps.some((s) => s.startedAt);
      return begun ? { state: "running", url, steps } : { state: "queued", url };
    }
    if (found.conclusion !== "success") {
      const [note, steps] = await Promise.all([
        this.github.getRunNote(head.owner, head.repo, found.id),
        this.github.getRunSteps(head.owner, head.repo, found.id),
      ]);
      if (note) return { state: "failed", reason: `${name} said: ${sayReport(note)}`, url, steps };
      const logged = await this.github.getRunError(head.owner, head.repo, found.id);
      return { state: "failed", reason: failureReason(found.conclusion, steps, name, { logged, ask: run.mode === "ask" }), url, steps };
    }
    const note = await this.github.getRunNote(head.owner, head.repo, found.id);
    if (run.mode === "ask") {
      return note ? { state: "answered", note, url } : { state: "failed", reason: `${name} finished but left no answer.`, url };
    }
    // An agent can report success without its commit ever reaching GitHub.
    const commitSha = await this.stagedSha(run);
    if (!commitSha || commitSha === run.beforeSha || commitSha === run.startSha) {
      return { state: "failed", reason: "the agent finished but pushed no new commit", url };
    }
    const check = run.check && readCheck(await this.github.getRunNote(head.owner, head.repo, found.id, CHECK_TITLE), commitSha);
    return { state: "staged", commitSha, ...(note ? { note } : {}), ...(check ? { check } : {}), url };
  }

  /** Stops the work on GitHub, so that it uses up nothing more. False when GitHub doesn't list the run yet. */
  async stop({ head, runId }: RunHandle): Promise<boolean> {
    const found = await this.github.findWorkflowRun({ owner: head.owner, repo: head.repo, workflow: FIX_WORKFLOW, title: runTitle(runId) });
    if (found && found.status !== "completed") await this.github.cancelRun(head.owner, head.repo, found.id);
    return found !== null;
  }

  /** Refuses unless the staged work is what the user was shown, and the PR branch is where the agent found it. */
  async checkReviewed(run: RunHandle, reviewedSha: string): Promise<void> {
    const commitSha = await this.stagedSha(run);
    if (!commitSha || commitSha === run.beforeSha) throw new Error("there is no staged commit to confirm");
    if (commitSha !== reviewedSha) {
      throw new Error("the staged work changed since you reviewed it; review it again");
    }
    const current = await this.github.getBranchSha(run.head);
    if (current !== run.beforeSha) {
      throw new Error("the PR branch changed while the agent was working; refresh and run it again");
    }
  }

  /**
   * Moves the PR branch to the staged work, as the user and without force. The
   * user reviewed it and answers for it, so the commit carries their name.
   * `reviewedSha` is the commit the user was shown; nothing else is ever used.
   */
  async confirm(run: RunHandle, reviewedSha: string): Promise<{ commitSha: string }> {
    await this.checkReviewed(run, reviewedSha);
    const own = await this.github.commitAsUser(run.head, run.beforeSha, reviewedSha);
    await this.github.fastForwardBranch(run.head, own);
    return { commitSha: own };
  }

  private async stagedSha(run: RunHandle): Promise<string | null> {
    if (!run.stagingBranch) return null;
    return this.github.getBranchSha({ ...run.head, branch: run.stagingBranch });
  }
}

/**
 * Optional adapter for repos that already run claude-code-action on @claude
 * comments. The comment is public and visible to the project's maintainers,
 * and the agent pushes straight to the PR, so there is nothing to confirm.
 */
export class ClaudeCommentAdapter implements AgentAdapter {
  readonly name = "claude-comment";
  private readonly github: GitHubClient;

  constructor(github: GitHubClient) {
    this.github = github;
  }

  async dispatch({ pr, head, instruction }: AgentTask): Promise<RunHandle> {
    const text = cleanInstruction(instruction);
    const beforeSha = await this.github.getBranchSha(head);
    if (!beforeSha) throw new Error(`branch ${head.branch} does not exist in ${head.owner}/${head.repo}`);
    const comment = await this.github.postComment(pr, `@claude ${text}`);
    return { adapter: this.name, runId: comment.id, head, beforeSha, url: comment.url };
  }

  // A comment can't yet be tied to its run, and a new commit could be anyone's.
  async status({ url }: RunHandle): Promise<RunStatus> {
    return { state: "unknown", url };
  }
}
