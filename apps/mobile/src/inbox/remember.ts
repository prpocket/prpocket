// The one place that holds what is known, and keeps the lists on the phone for the next start.
import * as SecureStore from "expo-secure-store";

import { USE_SAMPLE_DATA } from "../config";
import { changesNothing, Known } from "./known";
import { MAX_CHUNKS, pack, piecesIn, type Saved, split, unpack } from "./saved";

// One place for whoever is signed in, so that signing out leaves nobody's lists behind.
const keyOf = (piece: number) => `prpocket-lists-${piece}`;
const read = (piece: number) => SecureStore.getItemAsync(keyOf(piece));

let known = new Known();
/** What is on the phone now, to leave it alone when nothing changed. Null when that is uncertain. */
let onPhone: string | null = null;
let queue = Promise.resolve();
let waiting = false;

/** Take it once when a screen opens, so that an answer arriving after someone else signed in is not kept for them. */
export const knownNow = (): Known => known;

/** Reads the lists of the user who is signed in. A phone that can't is no problem: they are only a head start. */
export async function recall(user: string): Promise<void> {
  if (known.user === user) return;
  let saved: Saved = {};
  try {
    await queue;
    const first = USE_SAMPLE_DATA ? null : await read(0);
    const rest = await Promise.all(Array.from({ length: Math.max(0, piecesIn(first) - 1) }, (_, i) => read(i + 1)));
    saved = unpack([first, ...rest], user);
  } catch {
    // Loads as if there were none.
  }
  known = new Known(user, saved);
}

/** Forgets everything, here and on the phone. */
export function forget(): void {
  known = new Known();
  update();
}

/** Keeps a list for the next start. Does nothing when `mine` is no longer the signed-in user's. */
export function keep(mine: Known, change: Partial<Saved>): void {
  mine.saved = { ...mine.saved, ...change };
  if (mine === known && mine.user && !USE_SAMPLE_DATA) update();
}

/** One at a time, and always the latest: several lists often arrive together. */
function update(): void {
  if (waiting) return;
  waiting = true;
  queue = queue.then(async () => {
    waiting = false;
    const text = known.user ? pack(known.user, known.saved) : "";
    if (text === onPhone) return;
    onPhone = null;
    const pieces = split(text, Date.now().toString(36));
    try {
      await Promise.all(
        Array.from({ length: MAX_CHUNKS }, (_, i) => (i < pieces.length ? SecureStore.setItemAsync(keyOf(i), pieces[i]) : SecureStore.deleteItemAsync(keyOf(i)))),
      );
      onPhone = text;
    } catch {
      // Unreadable pieces are ignored at the next start.
    }
  });
}

/** Told by the data source about everything that is not a read, before and after. */
export function noteWrite(path: string): void {
  if (!changesNothing(path)) known.wroteAt = Date.now();
}
