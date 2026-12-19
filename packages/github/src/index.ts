import type {
  GitHubClient,
  HeadRef,
  PrRef,
  WorkflowRun,
} from "../../agents/src/index.ts";

export class GitHubError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

export interface GitHubRestOptions {
  /** A token for the signed-in user. It is only ever sent to `baseUrl`. */
  token: string;
  fetch?: typeof fetch;
  baseUrl?: string;
}

const seg = (s: string): string => encodeURIComponent(s);
/** Branch names contain slashes that must stay as path separators. */
const refPath = (branch: string): string => branch.split("/").map(seg).join("/");
const repoPath = (owner: string, repo: string): string => `/repos/${seg(owner)}/${seg(repo)}`;

/** The GitHub calls PRPocket's adapters need, over plain REST. */
export class GitHubRest implements GitHubClient {
  private readonly token: string;
  private readonly doFetch: typeof fetch;
  private readonly baseUrl: string;

  constructor(options: GitHubRestOptions) {
    if (!options.token.trim()) throw new Error("a GitHub token is required");
    this.token = options.token;
    this.doFetch = options.fetch ?? fetch;
    this.baseUrl = (options.baseUrl ?? "https://api.github.com").replace(/\/+$/, "");
  }

  async getDefaultBranch(owner: string, repo: string): Promise<string> {
    const data = await this.request("GET", repoPath(owner, repo));
    return str(data, "default_branch");
  }

  async getBranchSha(head: HeadRef): Promise<string | null> {
    const path = `${repoPath(head.owner, head.repo)}/git/ref/heads/${refPath(head.branch)}`;
    try {
      const data = await this.request("GET", path);
      return str(obj(data, "object"), "sha");
    } catch (error) {
      if (error instanceof GitHubError && error.status === 404) return null;
      throw error;
    }
  }

  async fastForwardBranch(head: HeadRef, sha: string): Promise<void> {
    const path = `${repoPath(head.owner, head.repo)}/git/refs/heads/${refPath(head.branch)}`;
    // force is always false: GitHub refuses unless `sha` descends from the current tip.
    await this.request("PATCH", path, { sha, force: false });
  }

  async postComment(pr: PrRef, body: string): Promise<{ id: string; url: string }> {
    const data = await this.request("POST", `${repoPath(pr.owner, pr.repo)}/issues/${pr.number}/comments`, { body });
    return { id: String((data as { id: unknown }).id), url: str(data, "html_url") };
  }

  async startWorkflow(request: {
    owner: string;
    repo: string;
    workflow: string;
    ref: string;
    inputs: Record<string, string>;
  }): Promise<void> {
    const path = `${repoPath(request.owner, request.repo)}/actions/workflows/${seg(request.workflow)}/dispatches`;
    await this.request("POST", path, { ref: request.ref, inputs: request.inputs });
  }

  async findWorkflowRun(query: {
    owner: string;
    repo: string;
    workflow: string;
    title: string;
  }): Promise<WorkflowRun | null> {
    const path =
      `${repoPath(query.owner, query.repo)}/actions/workflows/${seg(query.workflow)}/runs` +
      `?event=workflow_dispatch&per_page=50`;
    const data = await this.request("GET", path);
    const runs = (data as { workflow_runs?: unknown }).workflow_runs;
    if (!Array.isArray(runs)) throw new GitHubError("unexpected response: no workflow_runs list", 0);
    const match = runs.find((r) => (r as { display_title?: unknown }).display_title === query.title) as
      | { status?: unknown; conclusion?: unknown; html_url?: unknown }
      | undefined;
    if (!match) return null;
    return {
      status: match.status === "completed" ? "completed" : match.status === "in_progress" ? "in_progress" : "queued",
      conclusion: typeof match.conclusion === "string" ? match.conclusion : null,
      url: typeof match.html_url === "string" ? match.html_url : "",
    };
  }

  private async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const response = await this.doFetch(this.baseUrl + path, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "PRPocket",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let json: unknown = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    if (!response.ok) {
      const detail = (json as { message?: unknown } | null)?.message;
      const limited = response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0";
      // The message never includes the token or request headers.
      throw new GitHubError(
        `GitHub ${method} ${path} failed (${response.status}): ${limited ? "rate limit reached" : typeof detail === "string" ? detail : "no details"}`,
        response.status,
      );
    }
    return json;
  }
}

function obj(data: unknown, key: string): unknown {
  const value = (data as Record<string, unknown> | null)?.[key];
  if (value === null || typeof value !== "object") throw new GitHubError(`unexpected response: ${key} is missing`, 0);
  return value;
}

function str(data: unknown, key: string): string {
  const value = (data as Record<string, unknown> | null)?.[key];
  if (typeof value !== "string" || !value) throw new GitHubError(`unexpected response: ${key} is missing`, 0);
  return value;
}
