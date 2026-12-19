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
}

/** Plain data, so it can be stored and checked later. */
export interface RunHandle {
  adapter: string;
  runId: string;
  head: HeadRef;
  /** Commit the branch was on before the agent started. */
  beforeSha: string;
  url?: string;
}

export type RunStatus =
  | { state: "queued" | "running" | "unknown"; url?: string }
  | { state: "pushed"; commitSha: string; url?: string }
  | { state: "failed"; reason: string; url?: string };

/** One implementation per way of reaching an AI agent. */
export interface AgentAdapter {
  readonly name: string;
  dispatch(task: AgentTask): Promise<RunHandle>;
  status(run: RunHandle): Promise<RunStatus>;
}

export interface WorkflowRun {
  status: "queued" | "in_progress" | "completed";
  conclusion: string | null;
  url: string;
}

/** The GitHub calls adapters need. Injected so they can be tested offline. */
export interface GitHubClient {
  getDefaultBranch(owner: string, repo: string): Promise<string>;
  getBranchSha(head: HeadRef): Promise<string>;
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
  }): Promise<WorkflowRun | null>;
}

/** Must match templates/prpocket-fix.yml. */
export const FIX_WORKFLOW = "prpocket-fix.yml";
export const runTitle = (requestId: string): string => `PRPocket ${requestId}`;

function cleanInstruction(instruction: string): string {
  const trimmed = instruction.trim();
  if (!trimmed) throw new Error("instruction must not be empty");
  return trimmed;
}

/**
 * Default adapter. Starts the fix workflow in the contributor's own fork, so
 * the upstream project needs no setup and sees no extra comments.
 */
export class ClaudeWorkflowAdapter implements AgentAdapter {
  readonly name = "claude-workflow";
  private readonly github: GitHubClient;
  private readonly newId: () => string;

  constructor(github: GitHubClient, newId: () => string) {
    this.github = github;
    this.newId = newId;
  }

  async dispatch({ head, instruction }: AgentTask): Promise<RunHandle> {
    const text = cleanInstruction(instruction);
    const { owner, repo, branch } = head;
    const defaultBranch = await this.github.getDefaultBranch(owner, repo);
    if (branch === defaultBranch) {
      throw new Error(`refusing to run an agent on the default branch (${branch})`);
    }
    // Read before starting, so a later change can be detected.
    const beforeSha = await this.github.getBranchSha(head);
    const runId = this.newId();
    await this.github.startWorkflow({
      owner,
      repo,
      workflow: FIX_WORKFLOW,
      ref: defaultBranch,
      inputs: { branch, instruction: text, request_id: runId },
    });
    return { adapter: this.name, runId, head, beforeSha };
  }

  async status({ runId, head, beforeSha }: RunHandle): Promise<RunStatus> {
    const run = await this.github.findWorkflowRun({
      owner: head.owner,
      repo: head.repo,
      workflow: FIX_WORKFLOW,
      title: runTitle(runId),
    });
    if (!run) return { state: "queued" };
    const { url } = run;
    if (run.status === "queued") return { state: "queued", url };
    if (run.status === "in_progress") return { state: "running", url };
    if (run.conclusion !== "success") {
      return { state: "failed", reason: `workflow ended as ${run.conclusion ?? "unknown"}`, url };
    }
    // An agent can report success without its commit ever reaching the branch.
    const commitSha = await this.github.getBranchSha(head);
    if (commitSha === beforeSha) {
      return { state: "failed", reason: "the agent finished but no new commit reached the branch", url };
    }
    return { state: "pushed", commitSha, url };
  }
}

/**
 * Optional adapter for repos that already run claude-code-action on @claude
 * comments. The comment is public and visible to the project's maintainers.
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
    const comment = await this.github.postComment(pr, `@claude ${text}`);
    return { adapter: this.name, runId: comment.id, head, beforeSha, url: comment.url };
  }

  // A comment can't yet be tied to its run, and a new commit could be anyone's.
  async status({ url }: RunHandle): Promise<RunStatus> {
    return { state: "unknown", url };
  }
}
