// How strong a model Claude uses, asking for a second opinion, and trying again.
import type { RunMode, RunModel, RunView } from "./types.ts";

/** "automatic" is never sent: the workflow then leaves the model to Claude. */
export type ModelPick = "automatic" | RunModel;

export const MODELS: { model: ModelPick; label: string; hint: string }[] = [
  { model: "automatic", label: "Automatic", hint: "Claude's usual model for your account." },
  { model: "faster", label: "Faster", hint: "A lighter model. Quicker and easier on your Claude limits, for small changes and questions." },
  { model: "stronger", label: "Stronger", hint: "For hard tasks. It takes longer and uses more of your Claude limits." },
];

/** What the phone remembered, or "automatic" when that is nothing we know. */
export const readModel = (stored: string | null): ModelPick => MODELS.find((m) => m.model === stored)?.model ?? "automatic";

/** For the options of startRun. */
export const withModel = (model: ModelPick): { model?: RunModel } => (model === "automatic" ? {} : { model });

/** The model a run was started with, or null when it was left to Claude. */
export const modelLabel = ({ model }: Pick<RunView, "model">): string | null => MODELS.find((m) => m.model === model)?.label ?? null;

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
  // A token Claude refuses is refused for every model.
  if (run.state !== "failed" || run.reason?.includes("CLAUDE_CODE_OAUTH_TOKEN")) return null;
  return run.mode === "ask" ? { mode: "ask", words: "Try again to answer what I asked before." } : { mode: "change", words: "Try again to do what I asked before." };
}
