import { type ReactNode, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { useAgent } from "../agent";
import { feelChoice } from "../haptics";
import { useTheme } from "../theme";
import { Icon, type IconName, text } from "../ui";
import { saidPicks } from "./auto";
import type { Attachment } from "./logic";
import { ModeChoice } from "./ModeChoice";
import { ModelChoice } from "./ModelChoice";
import { type ModelPick, MODELS } from "./models";
import { AddReferences, ReferenceNote, ReferenceStrip } from "./ReferenceStrip";
import type { RunMode, RunModel } from "./types";
import type { References } from "./useReferences";

interface Props {
  words: string;
  onWords: (words: string) => void;
  placeholder: string;
  mode: RunMode;
  /** Left out where only one is possible. */
  onMode?: (mode: RunMode) => void;
  pick: ModelPick;
  onPick: (model: ModelPick) => void;
  /** The model the app picked, while the choice is left to it. */
  auto?: RunModel;
  /** A team gets it, whose AIs use their usual models. */
  team?: boolean;
  attached?: Attachment[];
  onRemove?: (attached: Attachment) => void;
  /** Pictures and a video. Left out where none can go along. */
  references?: References;
  /** Which picture is on its way to the server. */
  sending?: { at: number; of: number } | null;
  /** What it is about, above the words. */
  top?: ReactNode;
  busy: boolean;
  /** Left out when the page has a button of its own. */
  send?: { ready: boolean; onSend: () => void };
  autoFocus?: boolean;
  tall?: boolean;
}

const automatic = (ai: string): string => `picked for you: a lighter one for a quick question, a stronger one for a hard task, and ${ai}'s usual one for everything else.`;

/** The one box to write to Claude in. What was worked out from the words shows at the bottom, one tap away from being changed. */
export function Composer(props: Props) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const { mode, onMode, pick, auto, attached = [], send, busy, references, sending, team = false } = props;
  const [open, setOpen] = useState<"mode" | "model" | null>(null);
  const flip = (which: "mode" | "model") => {
    feelChoice();
    setOpen(open === which ? null : which);
  };
  // The line below the box says when the app picked it.
  const model = pick === "automatic" && !auto ? "Auto" : (MODELS.find((m) => m.model === (auto ?? pick))?.label ?? pick);
  const ready = send?.ready === true && !busy && references?.ready !== false;
  return (
    <View style={styles.all}>
      <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.agentMark }]}>
        {props.top}
        <TextInput
          accessibilityLabel={props.placeholder}
          autoFocus={props.autoFocus}
          multiline
          scrollEnabled={false}
          editable={!busy}
          placeholder={props.placeholder}
          placeholderTextColor={theme.muted}
          value={props.words}
          onChangeText={props.onWords}
          style={[styles.input, props.tall && styles.tall, { color: theme.text }]}
        />
        {attached.length > 0 && (
          <View style={styles.chips}>
            {attached.map((a) => (
              <Pressable
                key={a.id}
                accessibilityRole="button"
                accessibilityLabel={`${ai} sees: ${a.title}. Remove`}
                disabled={busy}
                hitSlop={4}
                onPress={() => props.onRemove?.(a)}
                style={[styles.chip, { backgroundColor: theme.agentSoft }]}
              >
                <Text numberOfLines={1} style={[text.small, styles.shrink, { color: theme.agent, fontWeight: "600" }]}>
                  {a.title}
                </Text>
                <Icon name="x" size={14} color={theme.agent} />
              </Pressable>
            ))}
          </View>
        )}
        {references && <ReferenceStrip references={references} busy={busy} />}
        <View style={styles.bar}>
          {references && <AddReferences references={references} busy={busy} />}
          {onMode ? (
            <Pill icon={mode === "ask" ? "comment-discussion" : "pencil"} label={mode === "ask" ? "Ask" : "Change"} about={`What ${ai} may do`} open={open === "mode"} disabled={busy} onPress={() => flip("mode")} />
          ) : (
            mode === "ask" && <Pill icon="comment-discussion" label="Ask" />
          )}
          {!team && <Pill icon="zap" label={model} about={`${ai}'s model`} open={open === "model"} disabled={busy} onPress={() => flip("model")} />}
          <View style={styles.grow} />
          {send && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={team ? "Send to the team" : `Send to ${ai}`}
              accessibilityState={{ disabled: !ready, busy }}
              disabled={!ready}
              hitSlop={6}
              onPress={send.onSend}
              style={({ pressed }) => [styles.send, { backgroundColor: ready || busy ? theme.agentStrong : theme.raised }, pressed && styles.pressed]}
            >
              {busy ? <ActivityIndicator color="#ffffff" /> : <Icon name="arrow-up" size={20} color={ready ? "#ffffff" : theme.muted} />}
            </Pressable>
          )}
        </View>
      </View>
      {sending && (
        <Text accessibilityLiveRegion="polite" style={[text.small, styles.said, { color: theme.muted }]}>
          {sending.of === 1 ? "Sending the picture" : `Sending pictures, ${sending.at} of ${sending.of}`}
        </Text>
      )}
      {busy && !sending && send && (
        <Text accessibilityLiveRegion="polite" style={[text.small, styles.said, { color: theme.muted }]}>
          {team ? "Starting the team" : `Starting ${ai}`}
        </Text>
      )}
      {references && !busy && <ReferenceNote references={references} />}
      {open === "mode" && onMode && (
        <ModeChoice
          mode={mode}
          onMode={(next) => {
            onMode(next);
            setOpen(null);
          }}
        />
      )}
      {open === "model" && !team && <ModelChoice model={pick} onModel={props.onPick} disabled={busy} automatic={automatic(ai)} />}
      {props.words.trim() !== "" && !team && (
        <Text accessibilityLiveRegion="polite" style={[text.small, styles.said, { color: theme.muted }]}>
          {saidPicks(mode, auto, ai)}
        </Text>
      )}
    </View>
  );
}

/** A choice that was made. Without `onPress` it can't be another. */
function Pill({ icon, label, about, open, disabled, onPress }: { icon: IconName; label: string; about?: string; open?: boolean; disabled?: boolean; onPress?: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={about ? `${about}: ${label}. Change` : label}
      accessibilityState={onPress ? { expanded: open, disabled } : undefined}
      disabled={!onPress || disabled}
      hitSlop={6}
      onPress={onPress}
      style={[styles.pill, { backgroundColor: open ? theme.agentSoft : theme.raised }]}
    >
      <Icon name={icon} size={14} color={open ? theme.agent : theme.muted} />
      <Text numberOfLines={1} style={[text.small, styles.shrink, { color: open ? theme.agent : theme.text, fontWeight: "600" }]}>
        {label}
      </Text>
      {onPress && <Icon name="chevron-down" size={12} color={open ? theme.agent : theme.muted} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  all: { gap: 10 },
  box: { borderWidth: 1.5, borderRadius: 24, padding: 12, gap: 10 },
  input: { minHeight: 52, fontSize: 17, lineHeight: 24, textAlignVertical: "top", paddingVertical: 0, paddingHorizontal: 4 },
  tall: { minHeight: 96, fontSize: 18, lineHeight: 25 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 12, minHeight: 34, maxWidth: "100%" },
  bar: { flexDirection: "row", alignItems: "center", gap: 8 },
  pill: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 11, minHeight: 36, flexShrink: 1 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pressed: { transform: [{ scale: 0.94 }] },
  shrink: { flexShrink: 1 },
  grow: { flex: 1 },
  said: { paddingHorizontal: 6 },
});
