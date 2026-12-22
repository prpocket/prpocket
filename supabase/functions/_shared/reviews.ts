// Reading and reviewing pull requests other people opened.
import { ApiError } from "./errors.ts";
import type { InboxDeps, User } from "./inbox.ts";

export interface PrFiles {
  headSha: string;
  files: { path: string; patch?: string; additions: number; deletions: number }[];
  truncated: boolean;
  url: string;
}

export async function getFiles(_deps: InboxDeps, _user: User, _id: string): Promise<PrFiles> {
  throw new ApiError("not_found", "not built yet");
}

export async function submitReview(
  _deps: InboxDeps,
  _user: User,
  _id: string,
  _body: { event?: unknown; body?: unknown; headSha?: unknown },
): Promise<{ url: string }> {
  throw new ApiError("not_found", "not built yet");
}
