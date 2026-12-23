// The Claude tab reads like a list of chats: a request and everything the user replied to it is one of them.
import { stateLabel, whereOf } from "./history.ts";
import { plainText } from "./logic.ts";
import type { RunLine } from "./types.ts";

export interface Chat {
  /** The latest message. The chat opens there. */
  last: RunLine;
  /** The first one that is known, which names the chat. */
  first: RunLine;
  messages: number;
}

/** Puts follow-ups together with what they follow. `lists` are newest first; a chat stays where its latest message is. */
export function chatsOf(lists: readonly (readonly RunLine[])[]): Chat[][] {
  const byId = new Map(lists.flat().map((run) => [run.id, run]));
  const followed = new Set([...byId.values()].map((run) => run.follows).filter((id) => id !== undefined && byId.has(id)));
  return lists.map((list) =>
    list.filter((run) => !followed.has(run.id)).map((last) => {
      let first = last;
      let messages = 1;
      // Never longer than the list, whatever the server says.
      while (first.follows !== undefined && byId.has(first.follows) && messages <= byId.size) {
        first = byId.get(first.follows)!;
        messages++;
      }
      return { last, first, messages };
    }),
  );
}

const LONG = 90;

/** What was asked, short enough for a title. Longer tasks start with what they are about. */
export function titleOf(asked: string): string {
  const line = plainText(asked).split("\n").find((l) => l.trim() !== "")?.replace(/\s+/g, " ").trim() ?? "";
  if (line.length <= LONG) return line.replace(/\.$/, "");
  const sentence = /^.{12,}?[.?!](?=\s)/.exec(line)?.[0] ?? line;
  return sentence.replace(/\.$/, "");
}

/** What came of it, on one line. Whose words they are shows already. */
export const resultOf = ({ result = "" }: Pick<RunLine, "result">): string => plainText(result).replace(/\s+/g, " ").trim().replace(/^(Claude|Codex|Gemini) said: /, "");

export function filterChats(chats: readonly Chat[], query: string): Chat[] {
  const parts = query.toLowerCase().split(/\s+/).filter(Boolean);
  return chats.filter(({ first, last }) => {
    const searched = [first.asked, last.asked, last.result, last.about?.title, last.about?.owner, whereOf(last), stateLabel(last)].join(" ").toLowerCase();
    return parts.every((part) => searched.includes(part));
  });
}

export function greeting(hour: number, login: string | null): string {
  const time = hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 18 ? "Good afternoon" : hour < 5 ? "Working late" : "Good evening";
  return login ? `${time}, ${login}` : time;
}
