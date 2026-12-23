import { useSyncExternalStore } from "react";

// Runs the user deleted, hidden from the moment they said so. Ids are never used twice.
let gone: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** `on` is false when it could not be deleted after all. */
export function setGone(id: string, on: boolean): void {
  gone = new Set(on ? [...gone, id] : [...gone].filter((one) => one !== id));
  for (const listener of listeners) listener();
}

export const useGone = (): ReadonlySet<string> => useSyncExternalStore(subscribe, () => gone, () => gone);
