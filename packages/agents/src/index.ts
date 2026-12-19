/** Identifies a pull request on GitHub. */
export interface PrRef {
  owner: string;
  repo: string;
  number: number;
}

/** Result of asking an agent to do some work on a PR. */
export interface DispatchResult {
  /** Opaque id used to look the run up later. */
  runId: string;
  /** URL of the comment or run that was created, if any. */
  url?: string;
}

export type RunStatus = "queued" | "running" | "pushed" | "failed" | "unknown";

/** One implementation per AI agent (Claude, Copilot, Codex...). */
export interface AgentAdapter {
  readonly name: string;
  dispatch(pr: PrRef, instruction: string): Promise<DispatchResult>;
  status(runId: string): Promise<RunStatus>;
}

/** Posts a PR comment. Injected so the adapter can be tested without GitHub. */
export type PostComment = (pr: PrRef, body: string) => Promise<{ id: string; url: string }>;

/**
 * Dispatches Claude by mentioning @claude in a PR comment. The target repo
 * must have the claude-code-action workflow installed for this to do anything.
 */
export class ClaudeAdapter implements AgentAdapter {
  readonly name = "claude";

  private readonly postComment: PostComment;

  constructor(postComment: PostComment) {
    this.postComment = postComment;
  }

  async dispatch(pr: PrRef, instruction: string): Promise<DispatchResult> {
    const trimmed = instruction.trim();
    if (!trimmed) throw new Error("instruction must not be empty");
    const comment = await this.postComment(pr, `@claude ${trimmed}`);
    return { runId: comment.id, url: comment.url };
  }

  // Tracking the resulting commit needs the GitHub webhook; not built yet.
  async status(_runId: string): Promise<RunStatus> {
    return "unknown";
  }
}
