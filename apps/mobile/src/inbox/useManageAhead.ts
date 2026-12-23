import { useEffect, useState } from "react";

import type { Known } from "./known";
import { type Item, manageKey, type ManageView } from "./manage";
import { knownNow } from "./remember";
import { prSource } from "./source";

/** Asks what the user may do to it, once when the page and the sheet want it at the same time. */
export async function readManage(known: Known, item: Item): Promise<ManageView> {
  const { value, at } = await known.manages.ask(manageKey(item), known.wroteAt, () => prSource.getManage(item, item.number));
  known.managed.set(manageKey(item), value, at);
  return value;
}

/** Reads it while the user looks at the page, so that Manage opens at once. Give it the item when the page itself is there. */
export function useManageAhead(item: Item | undefined): void {
  const [known] = useState(knownNow);
  const { owner, repo, number } = item ?? {};
  useEffect(() => {
    if (!owner || !repo || !number || known.managed.get(manageKey({ owner, repo, number }))) return;
    // Opening Manage asks again, and shows what went wrong.
    readManage(known, { owner, repo, number }).catch(() => undefined);
  }, [known, owner, repo, number]);
}
