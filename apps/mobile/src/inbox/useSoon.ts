import { useMemo, useRef, useState } from "react";
import { Alert, Share } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { openLink } from "../ui";
import { ApiError } from "./http";
import type { Item } from "./manage";
import { commentOf, replyOf, type Soon, withSoon } from "./soon";
import { prSource } from "./source";
import type { PrThread } from "./types";

interface Page {
  id: string;
  threads: readonly PrThread[];
  login: string | null;
  /** GitHub has it: make it part of what the page knows. */
  onDone: (one: Soon) => void;
  /** Loads the page again. */
  reload: () => Promise<void>;
  /** Puts back the words of a reply that was not posted. Null for a comment in no conversation. */
  onUnsent: (conversation: string | null, words: string) => void;
}

/** Shows replies and settled conversations at once, and takes them back when GitHub refuses. */
export function useSoon({ id, threads, login, onDone, reload, onUnsent }: Page) {
  const { signOut } = useAuth();
  const [soon, setSoon] = useState<Soon[]>([]);
  const count = useRef(0);

  // The message shows wherever the user is by then.
  const failed = (e: unknown, title: string, url: string, words?: string) => {
    const code = e instanceof ApiError ? e.code : "";
    if (code === "unauthenticated") void signOut();
    const unsure = code === "network" ? " It may have worked all the same, so look on GitHub before you try again." : "";
    Alert.alert(title, `${e instanceof Error ? e.message : "Something went wrong."}${unsure}`, [
      { text: "OK", style: "cancel" },
      ...(words ? [{ text: "Copy or share my text", onPress: () => void Share.share({ message: words }).catch(() => undefined) }] : []),
      { text: "Open on GitHub", onPress: () => openLink(url) },
    ]);
    if (unsure) void reload();
  };
  const send = async (one: Soon, work: () => Promise<void>): Promise<unknown> => {
    setSoon((all) => [...all, one]);
    let problem: unknown = null;
    try {
      await work();
      onDone(one);
    } catch (e) {
      problem = e ?? new Error("Something went wrong.");
    }
    setSoon((all) => all.filter((s) => s.key !== one.key));
    return problem;
  };

  return {
    threads: useMemo(() => withSoon(threads, soon), [threads, soon]),
    /** Conversations with something on its way. */
    pending: useMemo<ReadonlySet<string>>(() => new Set(soon.map((s) => s.thread)), [soon]),
    async resolve(thread: string, resolved: boolean, url: string) {
      const problem = await send({ key: String(count.current++), thread, resolved }, () => prSource.setResolved(id, thread, resolved));
      if (problem) failed(problem, resolved ? "It could not be resolved" : "It could not be opened again", url);
    },
    async comment(item: Item & { url: string }, words: string) {
      const problem = await send(commentOf(String(count.current++), login ?? "", words, new Date().toISOString(), item.url), () => prSource.postComment(item, item.number, words));
      if (!problem) return void reload();
      onUnsent(null, words);
      failed(problem, "Your comment was not posted", item.url, words);
    },
    async reply(conversation: string, thread: string, words: string, url: string) {
      const one = replyOf(threads, thread, String(count.current++), login ?? "", words, new Date().toISOString());
      if (!one) return onUnsent(conversation, words);
      const problem = await send(one, () => prSource.replyTo(id, thread, words));
      if (!problem) return void reload();
      onUnsent(conversation, words);
      failed(problem, "Your reply was not posted", url, words);
    },
  };
}
