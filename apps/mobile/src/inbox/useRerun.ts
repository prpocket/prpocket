import { useState } from "react";
import { Alert } from "react-native";

import { ApiError } from "./http";
import { historyWarning } from "./logic";
import { prSource } from "./source";
import type { PrDetail } from "./types";

const confirmPush = ({ owner, repo, head, badges }: PrDetail): Promise<boolean> =>
  new Promise((resolve) =>
    Alert.alert(
      "Push to run them again?",
      `Only ${owner}'s own people can restart checks in ${repo}. Instead, PRPocket can save your last commit again, with the same files and message, and push it as you. Every check then starts over.${
        badges.includes("approved") ? " The project may ask for approval again." : ""
      }\n\n${historyWarning(head.branch)}`,
      [
        { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
        { text: "Push", onPress: () => resolve(true) },
      ],
      { onDismiss: () => resolve(false) },
    ),
  );

/** Runs failed checks again: GitHub restarts them, or after a question the last commit is pushed again. */
export function useRerun({ onStarted, onMoved, onProblem }: { onStarted: (headSha: string) => void; onMoved: () => void; onProblem: (problem: string | null) => void }) {
  const [busy, setBusy] = useState(false);
  const rerun = async (pr: PrDetail) => {
    if (busy) return;
    setBusy(true);
    onProblem(null);
    try {
      let answer = await prSource.rerunChecks(pr.id, pr.headSha);
      if (!answer.started && (await confirmPush(pr))) answer = await prSource.rerunChecks(pr.id, pr.headSha, true);
      if (answer.started) onStarted(answer.headSha);
    } catch (e) {
      onProblem(e instanceof Error ? e.message : "Something went wrong.");
      if (e instanceof ApiError && e.code === "branch_moved") onMoved();
    } finally {
      setBusy(false);
    }
  };
  return { busy, rerun };
}
