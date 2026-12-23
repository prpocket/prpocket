// How strong a model the AI uses, asking for a second opinion, and trying again.
import { type Agent, agentOf } from "../agents.ts";
import type { RunMode, RunModel, RunView } from "./types.ts";

/** "automatic" is never sent: the workflow then leaves the model to the agent. */
export type ModelPick = "automatic" | RunModel;

export const MODELS: { model: ModelPick; label: string }[] = [
  { model: "automatic", label: "Automatic" },
  { model: "faster", label: "Faster" },
  { model: "stronger", label: "Stronger" },
];

/** What a choice means for this agent and for what the user pays. */
export function modelHint(model: ModelPick, { id, name, limits }: Agent): string {
  if (model === "faster") return `${id === "codex" ? "It thinks less" : "A lighter model"}. Quicker and easier on your ${limits}, for small changes and questions.`;
  if (model === "stronger") return `For hard tasks. It takes longer and uses more of your ${limits}.${id === "gemini" ? " Google's free key doesn't include it." : ""}`;
  return id === "gemini" ? "Gemini's Flash model, which the free key includes." : `${name}'s usual model for your account.`;
}

/** What the phone remembered, or "automatic" when that is nothing we know. */
export const readModel = (stored: string | null): ModelPick => MODELS.find((m) => m.model === stored)?.model ?? "automatic";

/** For the options of startRun. */
export const withModel = (model: ModelPick): { model?: RunModel } => (model === "automatic" ? {} : { model });

/** The model a run was started with, or null when it was left to the agent. */
export const modelLabel = ({ model }: Pick<RunView, "model">): string | null => MODELS.find((m) => m.model === model)?.label ?? null;

/** Whether it failed because of the key saved on GitHub. */
export const badKey = (run: Pick<RunView, "reason" | "agent">): boolean => run.reason?.includes(agentOf(run).secret) ?? false;

/** The reason sends the user to the setup page. Another try would fail the same way. */
export const onSetupPage = (run: Pick<RunView, "reason">): boolean => /on the setup page/i.test(run.reason ?? "");

const OPINION = "Give a second opinion on your change";
export const SECOND_OPINION = `${OPINION}

Read it as a strict reviewer who didn't write it, and don't rely on the earlier report. Check against the code:
1. Is it correct? Look for bugs, and for anything it breaks elsewhere.
2. Does it miss a case, or part of what was asked?
3. Does it change files or lines that don't belong to the task?
Say first whether it is ready to push or what must be fixed. Then list only real problems, the worst first, each with its file and line and how to fix it. If there are none, say so.`;

export const isOpinion = ({ instruction }: Pick<RunView, "instruction">): boolean => instruction.startsWith(OPINION);

/** What a new try with a stronger model starts from, or null when that is no help. */
export function strongerTry(run: RunView): { mode: RunMode; words: string } | null {
  if (run.model === "stronger") return null;
  if (run.state === "staged") return { mode: "change", words: "Go over this change again. Check it against everything I asked for, and fix what is wrong or missing." };
  // A key that is refused is refused for every model.
  if (run.state !== "failed" || badKey(run) || onSetupPage(run)) return null;
  return run.mode === "ask" ? { mode: "ask", words: "Try again to answer what I asked before." } : { mode: "change", words: "Try again to do what I asked before." };
}
