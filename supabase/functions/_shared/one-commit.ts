// Combining a pull request's commits into one, for projects that ask for that.
import { ApiError } from "./errors.ts";
import type { RunDeps } from "./runs.ts";

export interface OneCommit {
  wanted: boolean;
  commits: number;
  message: string;
}

export async function squash(_deps: RunDeps, _userId: string, _prId: string, _body: { headSha?: unknown }): Promise<{ headSha: string }> {
  throw new ApiError("not_found", "not built yet");
}
