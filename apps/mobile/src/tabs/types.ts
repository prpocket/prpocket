import type { SFSymbol } from "sf-symbols-typescript";

import type { IconName } from "../ui";

export interface Tab {
  /** The folder in app/(tabs). */
  name: string;
  title: string;
  icon: IconName;
  /** Apple's own icons, for its own tab bar. */
  sf: { default: SFSymbol; selected: SFSymbol };
  /** Claude's own tab, in its colour. */
  claude?: boolean;
  /** How many things wait there. */
  count?: number;
}

export const spokenTitle = ({ title, count }: Tab) => (count ? `${title}, ${count} waiting for you` : title);
