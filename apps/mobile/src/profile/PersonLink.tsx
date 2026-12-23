import type { ReactNode } from "react";
import { Pressable, type StyleProp, View, type ViewStyle } from "react-native";

import { go } from "../go";
import { isPerson } from "./profile";

interface Props {
  login: string;
  /** Bots have no profile, and neither has a name from somewhere else than GitHub. */
  off?: boolean;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/** Around someone's name and picture: a tap opens their profile. */
export function PersonLink({ login, off = false, children, style }: Props) {
  if (off || !isPerson(login)) return <View style={style}>{children}</View>;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={login}
      accessibilityHint="Opens their profile"
      hitSlop={8}
      onPress={() => go({ pathname: "/person/[login]", params: { login } })}
      style={({ pressed }) => [style, { opacity: pressed ? 0.5 : 1 }]}
    >
      {children}
    </Pressable>
  );
}
