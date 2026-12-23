// Which AI the user works with. The choice stays on this phone; the key stays in their GitHub.
import * as SecureStore from "expo-secure-store";
import { createContext, type ReactNode, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from "react";

import { type Agent, type AgentId, AGENTS, readAgent, setupFor } from "./agents";
import type { SetupReport } from "./inbox/types";

const keyOf = (userId: string) => `prpocket-agent-${userId}`;

let chosen: AgentId | null = null;
let owner: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const listen = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** For what runs outside of a screen, such as requests. */
export const chosenAgent = (): AgentId => chosen ?? "claude";

export function chooseAgent(id: AgentId): void {
  chosen = id;
  tell();
  // If the phone can't store it, it still counts until the app is closed.
  if (owner) SecureStore.setItemAsync(keyOf(owner), id).catch(() => undefined);
}

/** When the account is deleted. */
export const forgetAgent = (userId: string): Promise<void> => SecureStore.deleteItemAsync(keyOf(userId)).catch(() => undefined);

/** Brings back what this user of the phone chose, before anything is drawn in another agent's colour. */
export function useStoredAgent(userId: string | undefined): void {
  useLayoutEffect(() => {
    owner = userId ?? null;
    chosen = null;
    if (userId) {
      try {
        chosen = readAgent(SecureStore.getItem(keyOf(userId)));
      } catch {
        // Nothing can be read, so it starts with Claude.
      }
    }
    tell();
  }, [userId]);
}

const Scoped = createContext<AgentId | null>(null);

/** Everything inside is about work of this agent, whichever one the user would choose now. */
export const AgentScope = ({ agent, children }: { agent: AgentId | undefined; children: ReactNode }) => <Scoped value={agent ?? "claude"}>{children}</Scoped>;

/** Inside of that, for what happens next: a reply goes to the agent the user chose, whoever did the work before. */
export const ChosenScope = ({ children }: { children: ReactNode }) => <Scoped value={null}>{children}</Scoped>;

/** The user's choice, or null while they have made none. */
export const useChoice = (): AgentId | null => useSyncExternalStore(listen, () => chosen, () => chosen);

/** The agent this part of the screen is about. */
export function useAgent(): Agent {
  const scoped = useContext(Scoped);
  const choice = useChoice();
  return AGENTS[scoped ?? choice ?? "claude"];
}

/** Whether a repository is ready for the agent the user chose. */
export function useSetup<Setup extends SetupReport | undefined>(setup: Setup): Setup {
  const agent = useChoice() ?? "claude";
  return useMemo(() => (setup ? (setupFor(setup, agent) as Setup) : setup), [setup, agent]);
}
