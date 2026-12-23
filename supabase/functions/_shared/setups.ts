// Remembers for a while that a fork is ready for an agent, which rarely changes, so that
// opening a page doesn't ask GitHub again. Starting a run always looks for itself.
import type { AgentId } from "../../../packages/agents/src/agents.ts";
import { readyFor, type SetupReport } from "../../../packages/agents/src/setup.ts";
import { WORKFLOW_VERSION } from "../../../packages/agents/src/workflow.ts";
import type { Home } from "./home.ts";

export interface FoundSetup {
  setup: SetupReport;
  home: Home | null;
}

/** `workflow`: which of our versions was the newest then. */
export type KeptSetup = FoundSetup & { workflow: string };

export interface SetupStore {
  get(userId: string, place: string): Promise<{ found: KeptSetup; checkedAt: string } | null>;
  save(userId: string, place: string, found: KeptSetup, checkedAt: string): Promise<void>;
  /** Everything of this user's. */
  forget(userId: string): Promise<void>;
}

export const KEEP_SETUP_MS = 60 * 60_000;

/** `own`: that repository itself. Otherwise the user's copy of that project. */
export const placeOf = (own: boolean, { owner, repo }: Home): string => `${own ? "own" : "for"}:${owner}/${repo}`.toLowerCase();

/** Nothing missing, nothing newer to offer, and GitHub really said so. */
const isComplete = ({ setup, home }: FoundSetup, agent: AgentId): boolean =>
  home !== null && readyFor(setup, agent) && !setup.outdated && (agent !== "claude" || setup.checks.some((c) => c.id === "secret" && c.status === "ok"));

/** The store only saves time, so its failures never reach the page. */
const quietly = async <T>(work: Promise<T>): Promise<T | null> => {
  try {
    return await work;
  } catch (error) {
    console.error("remembered setup:", error instanceof Error ? error.message : "unknown error");
    return null;
  }
};

export async function rememberedSetup(store: SetupStore | undefined, userId: string, place: string, now: number, look: () => Promise<FoundSetup>, agent: AgentId = "claude"): Promise<FoundSetup> {
  if (!store) return look();
  const kept = await quietly(store.get(userId, place));
  const age = kept ? now - Date.parse(kept.checkedAt) : Infinity;
  if (kept && age >= 0 && age < KEEP_SETUP_MS && kept.found.workflow === WORKFLOW_VERSION && isComplete(kept.found, agent)) return { setup: kept.found.setup, home: kept.found.home };
  const found = await look();
  if (isComplete(found, agent)) await quietly(store.save(userId, place, { ...found, workflow: WORKFLOW_VERSION }, new Date(now).toISOString()));
  return found;
}

/** After a refusal, something was missing after all. The next page looks again. */
export const forgetSetups = async (store: SetupStore, userId: string): Promise<void> => void (await quietly(store.forget(userId)));
