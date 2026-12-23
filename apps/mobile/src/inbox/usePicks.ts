import { useState } from "react";

import { type Offer, pickAttachments, pickModel } from "./auto";
import { type Attachment, attachChecks, CONFLICT } from "./logic";
import { useMode } from "./ModeChoice";
import { useModel } from "./ModelChoice";
import { attachConversation, type Conversation } from "./review";
import type { PrDetail, RunMode, RunModel, SetupReport } from "./types";

/** What Claude could be shown about a pull request. On someone else's, only what people said. */
/** `merges`: whether the agent can resolve a conflict. */
export function offerOf(pr: PrDetail, open: readonly Conversation[], merges: boolean): Offer {
  const mine = pr.role !== "reviewer";
  return {
    checks: mine ? attachChecks(pr.checks) : null,
    conflict: mine && merges && pr.badges.includes("conflict") ? CONFLICT : null,
    talks: open.flatMap((c) => {
      const attachment = attachConversation(c);
      // The user's own name in their words is not about their own comments.
      return attachment ? [{ attachment, people: [...new Set(c.comments.map((one) => one.author.replace(/\[bot\]$/, "")))].filter((p) => p.toLowerCase() !== pr.head.owner.toLowerCase()), ...(c.path ? { path: c.path } : {}) }] : [];
    }),
  };
}

const NOTHING: Offer = { checks: null, conflict: null, talks: [] };

interface Context {
  offer?: Offer | null;
  /** What the user, or an idea they tapped, attached. */
  attached?: Attachment[];
  onAttached?: (attached: Attachment[]) => void;
  /** Only questions, as on someone else's branch. */
  readOnly?: boolean;
  setup?: SetupReport;
}

/** The mode, the model and the attachments for these words: worked out until the user chooses for themselves. */
export function usePicks(words: string, { offer, attached: own = [], onAttached = () => undefined, readOnly = false, setup }: Context) {
  const chosen = useMode(words, readOnly ? "ask" : "change");
  const mode: RunMode = readOnly ? "ask" : chosen.mode;
  const [pick, setPick] = useModel();
  const [touched, setTouched] = useState(false);

  const attached = touched || own.length > 0 ? own : pickAttachments(words, offer ?? NOTHING);
  const toggle = (a: Attachment) => {
    // From here on the user decides what goes along.
    setTouched(true);
    onAttached(attached.some((x) => x.id === a.id) ? attached.filter((x) => x.id !== a.id) : [...attached, a]);
  };
  // An older workflow doesn't take a model, and the usual one is always fine.
  const auto: RunModel | undefined = setup?.outdated ? undefined : pickModel(words, mode, attached);
  const model = pick === "automatic" ? auto : pick;
  const reset = () => {
    setTouched(false);
    chosen.setMode(null);
  };
  return { mode, setMode: chosen.setMode, pick, setPick, auto: pick === "automatic" ? auto : undefined, model, attached, toggle, reset };
}

export type Picks = ReturnType<typeof usePicks>;
