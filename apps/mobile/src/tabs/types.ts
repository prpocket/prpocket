import type { ImageRequireSource } from "react-native";
import type { SFSymbol } from "sf-symbols-typescript";

import type { IconName } from "../ui";

interface Pair<Of> {
  default: Of;
  selected: Of;
}

/** Apple's own icons for its own tab bar and Octicons elsewhere, or one drawn for this app. */
export type TabLook = { icon: Pair<IconName>; sf: Pair<SFSymbol> } | { image: Pair<ImageRequireSource> };

export interface Tab {
  /** The folder in app/(tabs). */
  name: string;
  title: string;
  look: TabLook;
  /** Claude's own tab, in its colour. */
  agent?: boolean;
  /** How many things wait there. */
  count?: number;
}

export const spokenTitle = ({ title, count }: Tab) => (count ? `${title}, ${count} waiting for you` : title);
