import { useMemo, useState } from "react";
import { Alert } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { openLink } from "../ui";
import { type Reaction, withReaction } from "./edit";
import { ApiError } from "./http";
import { explain, type Item } from "./manage";
import { InOrder } from "./soon";
import { prSource } from "./source";
import type { PrThread } from "./types";

const NONE: ReadonlySet<Reaction> = new Set();
interface Given {
  comment: string;
  content: Reaction;
  by: 1 | -1;
}

/** Reacting to comments and deleting one's own. A reaction shows at once, and is taken back when GitHub refuses. */
export function useTalk(item: (Item & { url: string }) | undefined, threads: PrThread[], change: (to: (threads: PrThread[]) => PrThread[]) => void, reload: () => Promise<void>) {
  const { signOut } = useAuth();
  const [mine, setMine] = useState<Record<string, ReadonlySet<Reaction>>>({});
  const given = (comment: string) => mine[comment] ?? NONE;
  // Kept apart until GitHub has them: the page may be read again in between, and that answer doesn't know them yet.
  const [soon, setSoon] = useState<Given[]>([]);
  const [queue] = useState(() => new InOrder());

  const failed = (title: string, e: unknown) => {
    if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
    Alert.alert(title, explain(e, true), [{ text: "OK", style: "cancel" }, { text: "Open on GitHub", onPress: () => item && openLink(item.url) }]);
  };
  return {
    threads: useMemo(() => soon.reduce((all, one) => withReaction(all, one.comment, one.content, one.by), threads), [threads, soon]),
    given,
    onReact(comment: string, content: Reaction) {
      if (!item) return;
      const on = !given(comment).has(content);
      const mark = (as: boolean) =>
        setMine((all) => {
          const next = new Set(all[comment]);
          if (as) next.add(content);
          else next.delete(content);
          return { ...all, [comment]: next };
        });
      const one: Given = { comment, content, by: on ? 1 : -1 };
      const drop = () => setSoon((all) => all.filter((s) => s !== one));
      mark(on);
      setSoon((all) => [...all, one]);
      queue.add(async () => {
        await prSource.react(item, item.number, comment, content, on);
        drop();
        change((all) => withReaction(all, comment, content, one.by));
        // The user may have given it before this page was opened, and then the number is one too high.
        if (queue.waiting === 1) void reload();
      }, (e) => {
        drop();
        mark(!on);
        failed("Your reaction was not saved", e);
      });
    },
    onDelete(comment: PrThread) {
      if (!item) return;
      Alert.alert("Delete your comment?", `It disappears from ${item.owner}/${item.repo} #${item.number} for everyone. This can't be undone.`, [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              await prSource.deleteComment(item, item.number, comment.id);
              change((threads) => threads.filter((t) => t.id !== comment.id));
            } catch (e) {
              failed("It could not be deleted", e);
            }
            void reload();
          },
        },
      ]);
    },
  };
}
