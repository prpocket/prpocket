// The real data source, following docs/API.md sections 4 and 5.
import type { AgentId } from "../agents.ts";
import { assignedCalls } from "./assigned.ts";
import { editCalls } from "./edit.ts";
import type { ManageView, Person, StateChange, WaitingChecks } from "./manage.ts";
import { readMerged } from "../profile/merged.ts";
import { readProfile } from "../profile/profile.ts";
import { teamCalls } from "../team/http.ts";
import { ticketCalls } from "./ticketsHttp.ts";
import type { Board, CheckupItem, Choices, IssuePage, IssueView, Label, LabelChoice, Me, NewsPage, PrDetail, PrFiles, PrPage, PullDraft, ProjectRef, ProjectView, PrSource, ReleaseNotes, RunDiff, RunHistory, RunLine, RunView, SimilarIssue, StartedIssue } from "./types.ts";

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

export interface HttpOptions {
  supabaseUrl: string;
  /** Where the server should run. */
  region?: string;
  /** The current Supabase access token, or null when signed out. */
  getToken(): Promise<string | null>;
  /** The AI the user chose, for what the server says about it. */
  agent?(): AgentId;
  /** Told before and after every request that is not a read. */
  onWrite?(path: string): void;
  /** Told after one that worked. */
  onWritten?(path: string): void;
  /** Told how long every answer took. */
  onAnswer?(line: string): void;
  fetch?: typeof fetch;
}

/** "GET /prs: 640 ms, of which the server 420 ms (eu-west-1; knew who after 60 ms)" */
export function timingLine(method: string, path: string, ms: number, headers: Headers): string {
  const took = (name: string) => new RegExp(`(?:^|,\\s*)${name};dur=(\\d+)`).exec(headers.get("Server-Timing") ?? "")?.[1];
  const [total, user] = [took("total"), took("user")];
  const about = [headers.get("x-sb-edge-region"), user && `knew who after ${user} ms`, took("start") && "had to start first"].filter(Boolean).join("; ");
  return `${method} ${path}: ${Math.round(ms)} ms${total ? `, of which the server ${total} ms` : ""}${about && ` (${about})`}`;
}

/** Reading gives up after this, so a lost connection never looks like loading forever. A first sync is the slowest. */
const READ_LIMIT_MS = 60_000;
/** Longer than the server can work on anything, so by then the answer is lost, not late. */
const WRITE_LIMIT_MS = 180_000;

export function httpPrSource({ supabaseUrl, region, agent, getToken, onWrite, onWritten, onAnswer, fetch: send = fetch }: HttpOptions): PrSource {
  async function call(path: string, method: "GET" | "POST" | "PUT" | "DELETE", payload?: unknown): Promise<unknown> {
    const token = await getToken();
    if (!token) throw new ApiError("unauthenticated", 401, "Please sign in again.");
    let response: Response;
    const reading = method === "GET";
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), reading ? READ_LIMIT_MS : WRITE_LIMIT_MS);
    if (!reading) onWrite?.(path);
    const asked = Date.now();
    try {
      response = await send(`${supabaseUrl}/functions/v1${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(region ? { "x-region": region } : {}), ...(payload === undefined ? {} : { "Content-Type": "application/json" }) },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
        signal: limit.signal,
      });
    } catch {
      // Anything that changes GitHub may have worked, so it must not be sent again without looking.
      const late = reading ? "PRPocket took too long to answer. Try again." : "PRPocket did not answer. Check what happened before you try again.";
      throw new ApiError("network", 0, limit.signal.aborted ? late : "Could not reach PRPocket. Check your connection.");
    } finally {
      clearTimeout(timer);
      if (!reading) onWrite?.(path);
    }
    onAnswer?.(timingLine(method, path, Date.now() - asked, response.headers));
    const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
    if (!response.ok) {
      const code = body?.error?.code ?? (response.status === 401 ? "unauthenticated" : "unknown");
      const wait = response.headers.get("Retry-After");
      const message =
        code === "rate_limited" && wait
          ? `Too many requests. Try again in ${wait} seconds.`
          : (body?.error?.message ?? `The server answered ${response.status}.`);
      throw new ApiError(code, response.status, message);
    }
    if (!reading) onWritten?.(path);
    return body;
  }

  const run = async (path: string, method: "GET" | "POST", payload?: unknown): Promise<RunView> => {
    const view = (await call(path, method, payload)) as RunView | null;
    if (typeof view?.id !== "string" || typeof view.state !== "string") {
      throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
    }
    return view;
  };
  /** Claude goes without saying, which an older backend understands too. */
  const other = (id = agent?.()): { agent?: AgentId } => {
    return id && id !== "claude" ? { agent: id } : {};
  };
  const forAgent = (path: string): string => (other().agent ? `${path}?agent=${other().agent}` : path);
  const runPath = (id: string, action = "") => `/runs/${encodeURIComponent(id)}${action}`;

  const projectPath = ({ owner, repo }: ProjectRef, rest = "") => `/projects/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${rest}`;

  return {
    ...editCalls(call, projectPath, () => new ApiError("unknown", 200, "The server sent an unexpected answer.")),
    ...ticketCalls(call, projectPath, () => new ApiError("unknown", 200, "The server sent an unexpected answer.")),
    ...assignedCalls(call, projectPath, () => new ApiError("unknown", 200, "The server sent an unexpected answer.")),
    ...teamCalls(call, () => new ApiError("unknown", 200, "The server sent an unexpected answer."), (error) => (error instanceof ApiError ? error.code : undefined)),
    async listProjects() {
      const found = (await call("/projects", "GET")) as { items: ProjectView[]; suggestions: ProjectRef[]; issues?: StartedIssue[] } | null;
      if (!Array.isArray(found?.items) || !Array.isArray(found.suggestions)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return found;
    },
    async addProject(project) {
      const added = (await call(projectPath(project), "PUT")) as ProjectView | null;
      if (typeof added?.repo !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return added;
    },
    async removeProject(project) {
      await call(projectPath(project), "DELETE");
    },
    async getBoard(project, after) {
      const board = (await call(projectPath(project, after ? `?after=${encodeURIComponent(after)}` : ""), "GET")) as Board | null;
      if (!Array.isArray(board?.pulls) || !Array.isArray(board.issues)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return board;
    },
    async listIssues(project, { after, filter }) {
      const query = [after && `after=${encodeURIComponent(after)}`, filter && `filter=${filter}`].filter(Boolean).join("&");
      const page = (await call(projectPath(project, `/issues${query && `?${query}`}`), "GET")) as IssuePage | null;
      if (!Array.isArray(page?.issues)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return page;
    },
    async getReleaseNotes(project) {
      const notes = (await call(projectPath(project, "/changes"), "GET").catch((error: unknown) => {
        // An older backend doesn't know the address. Its own words for that are no help.
        if (error instanceof ApiError && error.message === "no such endpoint") throw new ApiError(error.code, error.status, "Release notes aren't available yet. They come with the next update of PRPocket's server.");
        throw error;
      })) as ReleaseNotes | null;
      if (!Array.isArray(notes?.groups) || !Array.isArray(notes.thanks) || typeof notes.markdown !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return notes;
    },
    async openPull(project, number) {
      const opened = (await call(projectPath(project, `/pulls/${number}`), "POST")) as { id: string } | null;
      if (typeof opened?.id !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return opened;
    },
    async openIssue(project, number) {
      const opened = (await call(projectPath(project, `/issues/${number}`), "POST")) as { id: string } | null;
      if (typeof opened?.id !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return opened;
    },
    async getIssue(id) {
      const issue = (await call(forAgent(`/issues/${encodeURIComponent(id)}`), "GET")) as IssueView | null;
      if (!Array.isArray(issue?.comments) || typeof issue.setup?.ready !== "boolean") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return issue;
    },
    async getSimilar(id) {
      const found = (await call(`/issues/${encodeURIComponent(id)}/similar`, "GET")) as { items: SimilarIssue[] } | null;
      if (!Array.isArray(found?.items)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return found.items;
    },
    async getPullDraft(id) {
      const draft = (await call(`/issues/${encodeURIComponent(id)}/pull`, "GET")) as PullDraft | null;
      if (typeof draft?.body !== "string" || typeof draft.title !== "string" || typeof draft.url !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return draft;
    },
    async forgetIssue(id) {
      await call(`/issues/${encodeURIComponent(id)}`, "DELETE");
    },
    async answerIssue(id, body) {
      const answer = (await call(`/issues/${encodeURIComponent(id)}/comments`, "POST", { body })) as { url: string } | null;
      return { url: answer?.url ?? "" };
    },
    async closeIssue(id, reason) {
      await call(`/issues/${encodeURIComponent(id)}/close`, "POST", { reason });
    },
    async getLabels(project, number) {
      const choice = (await call(projectPath(project, `/labels/${number}`), "GET")) as LabelChoice | null;
      if (!Array.isArray(choice?.all) || !Array.isArray(choice.on)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return choice;
    },
    async changeLabels(project, number, change) {
      const changed = (await call(projectPath(project, `/labels/${number}`), "POST", change)) as { labels: Label[] } | null;
      if (!Array.isArray(changed?.labels)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return changed;
    },
    async getManage(project, number) {
      const view = (await call(projectPath(project, `/manage/${number}`), "GET")) as ManageView | null;
      if (!Array.isArray(view?.assignees) || !Array.isArray(view.requested) || !Array.isArray(view.suggested)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return view;
    },
    async findPeople(project, query) {
      const found = (await call(projectPath(project, `/people?q=${encodeURIComponent(query)}`), "GET")) as { people: Person[] } | null;
      if (!Array.isArray(found?.people)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return found;
    },
    async setPerson(project, number, which, login, on) {
      const list = (await call(projectPath(project, `/${which}/${number}`), "POST", { login, on })) as { people: Person[] } | null;
      if (!Array.isArray(list?.people)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return list;
    },
    async setState(project, number, state, body) {
      const change = (await call(projectPath(project, `/state/${number}`), "POST", { state, ...(body ? { body } : {}) })) as StateChange | null;
      if (change?.state !== state) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return change;
    },
    async getWaiting(project, number) {
      const waiting = (await call(projectPath(project, `/waiting/${number}`), "GET")) as WaitingChecks | null;
      if (!Array.isArray(waiting?.runs) || !Array.isArray(waiting.files) || typeof waiting.headSha !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return waiting;
    },
    async startWaiting(project, number, headSha, runs) {
      const answer = (await call(projectPath(project, `/waiting/${number}`), "POST", { headSha, runs })) as { started: number } | null;
      if (typeof answer?.started !== "number") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return answer;
    },
    startRun: (prId, instruction, requestKey, { onIssue, agent: by, ...options } = {}) =>
      run(`/${onIssue ? "issues" : "prs"}/${encodeURIComponent(prId)}/runs`, "POST", { instruction, requestKey, ...options, ...other(by) }),
    async addReference(data, frame) {
      const added = (await call("/references", "POST", { data, ...(frame ? { frame } : {}) }).catch((error: unknown) => {
        // An older backend.
        throw error instanceof ApiError && error.status === 404 ? new ApiError("not_found", 404, "PRPocket's server can't take pictures yet. Remove them, or try again later.") : error;
      })) as { id: string } | null;
      if (typeof added?.id !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return added;
    },
    async openSetup(prId, onIssue) {
      const setup = (await call(`/${onIssue ? "issues" : "prs"}/${encodeURIComponent(prId)}/setup`, "POST")) as { url: string; check: string | null } | null;
      if (typeof setup?.url !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return setup;
    },
    async updateBranch(prId) {
      const answer = (await call(`/prs/${encodeURIComponent(prId)}/update-branch`, "POST")) as { updated: boolean } | null;
      if (typeof answer?.updated !== "boolean") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return answer;
    },
    async rerunChecks(prId, headSha, push = false) {
      const answer = (await call(`/prs/${encodeURIComponent(prId)}/rerun`, "POST", { headSha, ...(push ? { push } : {}) })) as { started: boolean; headSha: string } | null;
      if (typeof answer?.started !== "boolean" || typeof answer.headSha !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return answer;
    },
    getRun: (id) => run(runPath(id), "GET"),
    confirmRun: (id, stagedSha, oneCommit = false) => run(runPath(id, "/confirm"), "POST", { stagedSha, ...(oneCommit ? { oneCommit } : {}) }),
    async squash(prId, headSha) {
      const answer = (await call(`/prs/${encodeURIComponent(prId)}/squash`, "POST", { headSha })) as { headSha: string } | null;
      if (typeof answer?.headSha !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return answer;
    },
    discardRun: (id) => run(runPath(id, "/discard"), "POST"),
    keepRun: (id) => run(runPath(id, "/keep"), "POST"),
    async listRuns({ before, filter }) {
      const query = [before && `before=${encodeURIComponent(before)}`, filter && `filter=${filter}`].filter(Boolean).join("&");
      const history = (await call(`/runs${query && `?${query}`}`, "GET")) as RunHistory | null;
      if (!Array.isArray(history?.items)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return history;
    },
    async getEarlier(id) {
      const found = (await call(runPath(id, "/earlier"), "GET")) as { items: RunLine[] } | null;
      if (!Array.isArray(found?.items)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return found.items;
    },
    async deleteRun(id) {
      await call(runPath(id), "DELETE");
    },
    async getDiff(id) {
      const diff = (await call(runPath(id, "/diff"), "GET")) as RunDiff | null;
      if (!Array.isArray(diff?.files) || typeof diff.stagedSha !== "string") {
        throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      }
      return diff;
    },
    async getFiles(prId) {
      const found = (await call(`/prs/${encodeURIComponent(prId)}/files`, "GET")) as PrFiles | null;
      if (!Array.isArray(found?.files) || typeof found.headSha !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return found;
    },
    async submitReview(prId, event, body, headSha, comments = []) {
      const review = (await call(`/prs/${encodeURIComponent(prId)}/review`, "POST", { event, body, headSha, ...(comments.length > 0 ? { comments } : {}) })) as { url: string } | null;
      if (typeof review?.url !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return review;
    },
    async replyTo(prId, thread, body) {
      await call(`/prs/${encodeURIComponent(prId)}/conversations/${encodeURIComponent(thread)}/reply`, "POST", { body });
    },
    async setResolved(prId, thread, resolved) {
      await call(`/prs/${encodeURIComponent(prId)}/conversations/${encodeURIComponent(thread)}/resolve`, "POST", { resolved });
    },
    async getCheckup(prId) {
      const checkup = (await call(`/prs/${encodeURIComponent(prId)}/checkup`, "GET")) as { items: CheckupItem[] } | null;
      if (!Array.isArray(checkup?.items)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return checkup;
    },
    async me() {
      const me = (await call("/me", "GET")) as Me | null;
      if (typeof me?.login !== "string" || !Array.isArray(me.installations)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return me;
    },
    async getProfile(login) {
      const profile = readProfile(await call(login === undefined ? "/me/profile" : `/me/people/${encodeURIComponent(login)}`, "GET"));
      // An older backend answers this as it does GET /me.
      if (!profile) throw new ApiError("unknown", 200, "PRPocket's server can't show profiles yet. Try again later.");
      return profile;
    },
    listMerged: async () => readMerged(await call("/me/merged", "GET")),
    async deleteAccount() {
      await call("/me", "DELETE");
    },
    async addPhone(expoToken) {
      const answer = (await call("/me/push-token", "PUT", { expoToken })) as { welcome: "sent" | "failed" | "not_needed" } | null;
      if (typeof answer?.welcome !== "string") throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return answer;
    },
    async removePhone(expoToken) {
      await call("/me/push-token", "DELETE", { expoToken });
    },
    async getChoices() {
      // An older backend answers this as it does GET /me.
      const answer = (await call("/me/notifications", "GET")) as { kinds?: Choices } | null;
      return answer?.kinds ?? null;
    },
    async setChoice(kind, on) {
      const answer = (await call("/me/notifications", "PUT", { kind, on })) as { kinds?: Choices } | null;
      if (answer?.kinds?.[kind] !== on) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
    },
    async setMuted(prId, muted) {
      const answer = (await call(`/prs/${encodeURIComponent(prId)}/mute`, "PUT", { muted })) as { muted?: boolean } | null;
      if (answer?.muted !== muted) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
    },
    async listNews({ before, unread }) {
      const query = [before && `before=${encodeURIComponent(before)}`, unread && "filter=unread"].filter(Boolean).join("&");
      // An older backend answers this as it does GET /me.
      const page = (await call(`/me/news${query && `?${query}`}`, "GET")) as NewsPage | null;
      if (!Array.isArray(page?.items)) throw new ApiError("unknown", 200, "PRPocket's server doesn't keep an inbox yet.");
      return page;
    },
    async markNews(mark) {
      // Never DELETE: an older backend takes that on any path under /me as deleting the account.
      await call("/me/news", "PUT", mark);
    },
    async list(cursor, role) {
      const params = [role === "reviewer" ? "role=reviewer" : "", cursor ? `cursor=${encodeURIComponent(cursor)}` : ""].filter(Boolean).join("&");
      const query = params && `?${params}`;
      const page = (await call(`/prs${query}`, "GET")) as PrPage | null;
      if (!Array.isArray(page?.items)) throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      return page;
    },
    async get(id) {
      const pr = (await call(forAgent(`/prs/${encodeURIComponent(id)}`), "GET")) as PrDetail | null;
      if (!Array.isArray(pr?.threads) || !Array.isArray(pr.checks)) {
        throw new ApiError("unknown", 200, "The server sent an unexpected answer.");
      }
      return pr;
    },
    async refresh() {
      try {
        await call("/prs/refresh", "POST");
      } catch (error) {
        // At most once a minute: the list we already have is recent enough.
        if (!(error instanceof ApiError && error.code === "rate_limited")) throw error;
      }
    },
  };
}
