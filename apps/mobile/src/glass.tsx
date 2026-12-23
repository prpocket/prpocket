// Apple's Liquid Glass where the phone has it (iOS 26 and later), and a frosted look elsewhere.
import { BlurView } from "expo-blur";
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import type { ReactNode } from "react";
import { Platform, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";

import { useTheme } from "./theme";

/** Some early iOS 26 versions have the design but crash when an app asks for it, hence both questions. */
export const LIQUID = Platform.OS === "ios" && isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

/** iOS before 26 blurs with the material of its own bars. */
const MATERIAL = Platform.OS === "ios";
const BLUR = Platform.OS === "web" ? ({ backdropFilter: "blur(22px) saturate(180%)" } as ViewStyle) : null;

interface Props {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Colours the glass, for the one main action. */
  tint?: string;
  /** Reacts to touch. For things that can be pressed. */
  interactive?: boolean;
}

/**
 * For controls that float over the page. What people read stays on solid cards.
 * Never put opacity on this or on a parent: iOS then stops drawing the glass.
 */
export function Glass({ children, style, tint, interactive = false }: Props) {
  const theme = useTheme();
  if (LIQUID) {
    return (
      <GlassView isInteractive={interactive} tintColor={tint ?? theme.glassTint} style={style}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[styles.frosted, { backgroundColor: tint ?? (MATERIAL ? "transparent" : BLUR ? theme.glass : theme.glassSolid), borderColor: theme.glassEdge, boxShadow: theme.glassShadow }, BLUR, style]}>
      {MATERIAL && !tint && <BlurView tint="systemChromeMaterial" intensity={100} style={[StyleSheet.absoluteFill, { borderRadius: StyleSheet.flatten(style)?.borderRadius, overflow: "hidden" }]} />}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({ frosted: { borderWidth: StyleSheet.hairlineWidth } });
