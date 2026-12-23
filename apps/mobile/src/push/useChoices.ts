import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";

import { knownNow } from "../inbox/remember";
import { prSource } from "../inbox/source";
import type { Choices } from "../inbox/types";

const messageOf = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

/** What the user wants to be notified about, while notifications are on. */
export function useChoices(on: boolean) {
  /** As the server has them. Null while they are unknown, and when the backend is too old to have any. */
  const [known] = useState(knownNow);
  const [saved, setSaved] = useState<Choices | null>(known.choices ?? null);
  /** Where a switch is going while the server is told. */
  const [going, setGoing] = useState<Choices>({});
  const [problem, setProblem] = useState<string | null>(null);
  const writes = useRef(0);

  const load = useCallback(async () => {
    const before = writes.current;
    try {
      const next = await prSource.getChoices();
      // A choice made meanwhile is newer than this answer.
      if (writes.current === before) {
        known.sawChoices(next ?? undefined);
        setSaved(next);
      }
      setProblem(null);
    } catch (e) {
      setProblem(messageOf(e));
    }
  }, [known]);
  useFocusEffect(
    useCallback(() => {
      if (on) void load();
    }, [on, load]),
  );

  const change = async (kind: string, next: boolean) => {
    writes.current++;
    setGoing((all) => ({ ...all, [kind]: next }));
    let failure: string | null = null;
    try {
      await prSource.setChoice(kind, next);
      known.sawChoices({ ...known.choices, [kind]: next });
      setSaved((all) => ({ ...all, [kind]: next }));
    } catch (e) {
      failure = messageOf(e);
    }
    writes.current++;
    setGoing(({ [kind]: _, ...rest }) => rest);
    if (failure === null) return;
    Alert.alert("Could not save your choice", failure);
    // It may have arrived all the same.
    void load();
  };

  return { choices: saved && { ...saved, ...going }, isSaving: (kind: string) => kind in going, problem, load, change };
}
