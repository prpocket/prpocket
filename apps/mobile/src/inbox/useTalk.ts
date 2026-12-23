import { useState } from "react";
import { Alert } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { openLink } from "../ui";
import { type Reaction, withReaction } from "./edit";
import { ApiError } from "./http";
import { explain, type Item } from "./manage";
import { prSource } from "./source";
import type { PrThread } from "./types";

const NONE: ReadonlySet<Reaction> = new Set();

/** Reacting to comments and deleting one's own. A reaction shows at once, and is taken back when GitHub refuses. */
export function useTalk(item: (Item & { url: string }) | undefined, change: (to: (threads: PrThread[]) => PrThread[]) => void, reload: () => Promise<void>) {
  const { signOut } = useAuth();
  const [mine, setMine] = useState<Record<string, ReadonlySet<Reaction>>>({});
  const given = (comment: string) => mine[comment] ?? NONE;

  const failed = (title: string, e: unknown) => {
    if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
    Alert.alert(title, explain(e, true), [{ text: "OK", style: "cancel" }, { text: "Open on GitHub", onPress: () => item && openLink(item.url) }]);
  };
  return {
    given,
    async onReact(comment: string, content: Reaction) {
      if (!item) return;
      const on = !given(comment).has(content);
      const show = (as: boolean) => {
        setMine((all) => {
          const next = new Set(all[comment]);
          if (as) next.add(content);
          else next.delete(content);
          return { ...all, [comment]: next };
        });
        change((threads) => withReaction(threads, comment, content, as ? 1 : -1));
      };
      show(on);
      try {
        await prSource.react(item, item.number, comment, content, on);
        // The user may have given it before this page was opened, and then the number is one too high.
        void reload();
      } catch (e) {
        show(!on);
        failed("Your reaction was not saved", e);
      }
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
