// What the user just did, shown before GitHub has answered. It is taken back when GitHub refuses.
// Pushing code, posting a review and closing something are never here: they say so only once they are done.
import type { Person } from "./manage.ts";
import type { PrThread } from "./types.ts";

/** Something that is on its way to GitHub. */
export type Soon = { key: string; thread: string } & ({ resolved: boolean } | { reply: PrThread });

const SENDING = "sending:";
export const isSending = ({ id }: Pick<PrThread, "id">): boolean => id.startsWith(SENDING);

/** The reply as it will look. Null when its conversation is not there anymore. */
export function replyOf(threads: readonly PrThread[], thread: string, key: string, author: string, body: string, at: string): Soon | null {
  const last = threads.findLast((t) => t.thread === thread);
  return last ? { key, thread, reply: { ...last, id: `${SENDING}${key}`, author, isBot: false, body, at } } : null;
}

/** A new comment that is in no conversation. */
export const commentOf = (key: string, author: string, body: string, at: string, url: string): Soon => ({ key, thread: "", reply: { id: `${SENDING}${key}`, author, isBot: false, body, url, at } });

export function withSoon(threads: readonly PrThread[], soon: readonly Soon[]): PrThread[] {
  return soon.reduce<PrThread[]>(
    (all, one) => ("reply" in one ? [...all, one.reply] : all.map((t) => (t.thread === one.thread ? { ...t, resolved: one.resolved } : t))),
    [...threads],
  );
}

/** Once GitHub has it. The next load brings the reply's own id. */
export const settled = (threads: readonly PrThread[], one: Soon): PrThread[] =>
  withSoon(threads, ["reply" in one ? { ...one, reply: { ...one.reply, id: `sent:${one.key}` } } : one]);

/** The list with someone added or taken off. Neither twice. */
export function withPerson(people: readonly Person[], person: Person, on: boolean): Person[] {
  const others = people.filter((p) => p.login.toLowerCase() !== person.login.toLowerCase());
  return !on ? others : others.length < people.length ? [...people] : [...people, person];
}

/** Sends one thing after the other, in the order they were tapped. */
export class InOrder {
  /** Once everything was sent. False when something was refused. */
  done: Promise<boolean> = Promise.resolve(true);
  /** How many are not done, the one being sent included. */
  waiting = 0;
  /** How many there ever were. */
  added = 0;
  add(work: () => Promise<void>, onRefused: (error: unknown) => void): void {
    this.waiting++;
    this.added++;
    this.done = this.done.then(async (all) => {
      try {
        await work();
        return all;
      } catch (error) {
        onRefused(error);
        return false;
      } finally {
        this.waiting--;
      }
    });
  }
}
