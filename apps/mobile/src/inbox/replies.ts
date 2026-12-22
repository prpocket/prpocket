// Texts a reviewer uses again and again. Kept on the phone only.
export interface Reply {
  id: string;
  text: string;
}

export const MAX_REPLIES = 20;
export const MAX_REPLY = 1_000;

/** Offered until the user changes the list. */
export const STARTERS: Reply[] = [
  { id: "thanks", text: "Thanks for working on this!" },
  { id: "test", text: "Could you add a test that fails without this change?" },
  { id: "update", text: "Please update your branch with the latest code and resolve the conflicts." },
  { id: "why", text: "Could you describe why this change is needed, and link the issue it belongs to?" },
  { id: "small", text: "This does several things at once. Could you split it into smaller pull requests?" },
];

/** What was stored, or the starters when nothing usable was. */
export function readReplies(stored: string | null): Reply[] {
  try {
    const list: unknown = JSON.parse(stored ?? "");
    if (Array.isArray(list)) return list.filter((r): r is Reply => typeof r?.id === "string" && typeof r?.text === "string" && r.text.trim() !== "");
  } catch {
    // Falls through.
  }
  return STARTERS;
}

/** Newest first. Null when it can't be added: empty, too long, already there, or the list is full. */
export function addReply(replies: readonly Reply[], text: string, id: string): Reply[] | null {
  const words = text.trim();
  if (!words || words.length > MAX_REPLY || replies.length >= MAX_REPLIES || replies.some((r) => r.text === words)) return null;
  return [{ id, text: words }, ...replies];
}

/** Puts a reply after what is already written. */
export const insertReply = (body: string, reply: string): string => (body.trim() ? `${body.trimEnd()}\n\n${reply}` : reply);
