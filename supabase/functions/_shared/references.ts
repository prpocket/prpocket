// Pictures the user sends along with a task. They stay here only until the run ends, and
// only the job that runs the AI can fetch them. Storage and GitHub are injected.
import { FIX_WORKFLOW, runTitle } from "../../../packages/agents/src/index.ts";
import { ApiError } from "./errors.ts";
import type { JobClaims } from "./references-token.ts";

/** Six pictures, and eight moments of a video. */
export const MAX_REFERENCES = 14;
/** One picture as base64: a megabyte. */
export const MAX_DATA = 1_400_000;
/** Two full sets, for someone who starts over. Older ones that no run uses make room. */
export const MAX_UNUSED = 2 * MAX_REFERENCES;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface Picture {
  /** A JPEG as base64. */
  data: string;
  /** A moment from a video. */
  frame: boolean;
}

/** What starting and ending a run needs of them. */
export interface RunReferences {
  /** Ties unused pictures of this user to the run. False when not all of them are there. */
  bind(userId: string, runId: string, place: string, ids: string[]): Promise<boolean>;
  /** Makes them unused again, for a run that did not start. */
  release(userId: string, runId: string): Promise<void>;
  drop(userId: string, runId: string): Promise<void>;
}

export interface ReferenceStore extends RunReferences {
  /** Keeps the newest `keep` unused ones of this user. */
  add(userId: string, picture: Picture, keep: number): Promise<string>;
  userByGitHubId(githubId: number): Promise<string | null>;
  /** In the order they were sent. Null unless the run is still being worked on. */
  forRun(userId: string, runId: string): Promise<{ place: string; pictures: Picture[] } | null>;
}

/** The ids in a request to start a run. */
export function checkedReferences(ids: unknown): string[] {
  if (ids === undefined) return [];
  if (!Array.isArray(ids) || !ids.every((id): id is string => typeof id === "string" && UUID.test(id)) || new Set(ids).size !== ids.length) {
    throw new ApiError("invalid_request", "references must be ids from POST /references");
  }
  if (ids.length > MAX_REFERENCES) throw new ApiError("invalid_request", "Add up to 6 pictures and one video.");
  return ids;
}

/** A picture and a little around it. Stops reading at more than that, whatever length the request claims: anyone can send one. */
export async function bodyOf(request: Request): Promise<Record<string, unknown>> {
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
    size += part.value.length;
    if (size > MAX_DATA + 1_000) {
      await reader?.cancel();
      throw new ApiError("invalid_request", "This picture is too large.");
    }
    chunks.push(part.value);
  }
  try {
    return JSON.parse(await new Blob(chunks).text()) ?? {};
  } catch {
    return {};
  }
}

export async function addReference(store: Pick<ReferenceStore, "add">, userId: string, body: { data?: unknown; frame?: unknown }): Promise<{ id: string }> {
  const { data, frame } = body;
  if (typeof data !== "string" || !data) throw new ApiError("invalid_request", "data must be a picture as base64");
  if (data.length > MAX_DATA) throw new ApiError("invalid_request", "This picture is too large.");
  // "/9j/" is FF D8 FF, how every JPEG starts.
  if (!data.startsWith("/9j/") || data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw new ApiError("invalid_request", "Only JPEG pictures can be added.");
  }
  if (frame !== undefined && typeof frame !== "boolean") throw new ApiError("invalid_request", "frame must be true or false");
  return { id: await store.add(userId, { data, frame: frame === true }, MAX_UNUSED) };
}

export interface HandOverDeps {
  store: Pick<ReferenceStore, "userByGitHubId" | "forRun">;
  /** Null for a token that GitHub did not sign for this. */
  verify(token: string): Promise<JobClaims | null>;
  /** The title of a workflow run, read as this user. */
  title(userId: string, repository: string, runId: string): Promise<string | null>;
}

/** Which workflow a claim names, without the branch. */
const fileOf = (ref: string): string => ref.toLowerCase().split("@refs/heads/")[0];

/** Gives a run its pictures. Whoever asks for another's learns nothing: every refusal is the same. */
export async function handOver(deps: HandOverDeps, token: string, body: { run?: unknown }): Promise<{ files: { data: string; frame?: true }[] }> {
  const refuse = (why: string) => {
    console.error("references refused:", why);
    return new ApiError("not_found", "no such run");
  };
  const { run } = body;
  if (typeof run !== "string" || !UUID.test(run)) throw refuse("no run id");
  const claims = await deps.verify(token);
  if (!claims) throw refuse("the token");
  const workflow = `${claims.repository}/.github/workflows/${FIX_WORKFLOW}`.toLowerCase();
  if (claims.event !== "workflow_dispatch") throw refuse("the event");
  if (fileOf(claims.workflowRef) !== workflow || fileOf(claims.jobWorkflowRef) !== workflow) throw refuse("the workflow");
  if (!/^\d{1,15}$/.test(claims.actorId) || !/^\d{1,20}$/.test(claims.runId)) throw refuse("the numbers");
  const userId = await deps.store.userByGitHubId(Number(claims.actorId));
  const found = userId && (await deps.store.forRun(userId, run));
  if (!found) throw refuse("no pictures for this user and run");
  if (found.place.toLowerCase() !== claims.repository.toLowerCase()) throw refuse("the repository");
  // The token names GitHub's own run. Its title ties that to ours.
  if ((await deps.title(userId, claims.repository, claims.runId)) !== runTitle(run)) throw refuse("another run");
  return { files: found.pictures.map(({ data, frame }) => ({ data, ...(frame ? { frame } : {}) })) };
}
