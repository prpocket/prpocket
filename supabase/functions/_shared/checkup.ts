// What a project usually expects of a pull request, checked without any AI.
import { ApiError } from "./errors.ts";
import type { InboxDeps, User } from "./inbox.ts";

export interface CheckupItem {
  id: string;
  status: "ok" | "warn" | "unknown";
  title: string;
  detail: string;
  url?: string;
  ask?: string;
}

export async function getCheckup(_deps: InboxDeps, _user: User, _id: string): Promise<{ items: CheckupItem[] }> {
  throw new ApiError("not_found", "not built yet");
}
