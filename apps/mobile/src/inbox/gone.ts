import { useSyncExternalStore } from "react";

// Runs the user deleted and pull requests they closed, hidden from the moment that is done. Ids are never used twice.
let gone: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** `on` is false when it is there after all: it could not be deleted, or was opened again. */
export function setGone(id: string, on: boolean): void {
  if (gone.has(id) === on) return;
  gone = new Set(on ? [...gone, id] : [...gone].filter((one) => one !== id));
  for (const listener of listeners) listener();
}

export const useGone = (): ReadonlySet<string> => useSyncExternalStore(subscribe, () => gone, () => gone);
