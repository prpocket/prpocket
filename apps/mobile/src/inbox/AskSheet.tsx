import * as Crypto from "expo-crypto";
import { useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { useTheme } from "../theme";
import { Icon, SectionTitle, text, TextButton } from "../ui";
import { type Attachment, attachChecks, buildInstruction, CONFLICT, plainText, timeAgo } from "./logic";
import { IdeaRow } from "./IdeaRow";
import { prIdeas } from "./ideas";
import { ModeChoice, useMode } from "./ModeChoice";
import { ModelChoice, useModel } from "./ModelChoice";
import { withModel } from "./models";
import { attachConversation, type Conversation, openConversations, overLimit } from "./review";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import type { PrDetail, RunView } from "./types";
import { useLogin } from "./useLogin";

interface Props {
  pr: PrDetail;
  conversations: Conversation[];
  now: number;
  words: string;
  attached: Attachment[];
  onWords: (words: string) => void;
  onAttached: (attached: Attachment[]) => void;
  onClose: () => void;
  onStarted: (run: RunView) => void;
}

const RECENT = 15;

/** Write what Claude should do, and pick what it needs to see. */
export function AskSheet({ pr, conversations, now, words, attached, onWords, onAttached, onClose, onStarted }: Props) {
  const theme = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  // Someone else's branch can only be asked about.
  const readOnly = pr.role === "reviewer";
  const { mode, guessed, setMode } = useMode(words, readOnly ? "ask" : "change");
  const [model, setModel] = useModel();
  const login = useLogin();
  const home = pr.home ?? pr.head;
  // Kept for the same text, so a retry after a lost answer can't start Claude twice.
  const request = useRef({ text: "", key: "" });

  const instruction = buildInstruction(words, attached);
  const over = overLimit(words, attached);
  const canSend = (mode === "ask" ? words.trim() !== "" : instruction !== "") && over === 0 && !busy;
  const has = (id: string) => attached.some((a) => a.id === id);
  const toggle = (a: Attachment) => onAttached(has(a.id) ? attached.filter((x) => x.id !== a.id) : [...attached, a]);

  const checks = attachChecks(pr.checks);
  const quick = readOnly ? [] : [checks, pr.badges.includes("conflict") ? CONFLICT : null].filter((a) => a !== null);
  const comments = conversations
    .flatMap((c) => {
      const attachment = attachConversation(c);
      return attachment ? [{ attachment, last: c.comments[c.comments.length - 1] }] : [];
    })
    .slice(0, RECENT);

  const send = async () => {
    const same = `${mode} ${model} ${instruction}`;
    if (request.current.text !== same) request.current = { text: same, key: Crypto.randomUUID() };
    setBusy(true);
    setError(null);
    try {
      onStarted(await prSource.startRun(pr.id, instruction, request.current.key, { mode, ...withModel(model), includeFailures: has("checks") }));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Ask Claude"
      // Stays open while sending, so the answer is never missed.
      onClose={() => !busy && onClose()}
      action={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send to Claude"
          accessibilityState={{ disabled: !canSend, busy }}
          disabled={!canSend}
          hitSlop={8}
          onPress={() => void send()}
          style={[styles.send, { backgroundColor: canSend || busy ? theme.claudeStrong : theme.raised }]}
        >
          {busy ? <ActivityIndicator color="#ffffff" /> : <Icon name="arrow-up" size={20} color={canSend ? "#ffffff" : theme.muted} />}
        </Pressable>
      }
    >
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      {!readOnly && <ModeChoice mode={mode} guessed={guessed} onMode={setMode} />}
      <View style={[styles.box, { backgroundColor: theme.card, borderColor: theme.claudeMark }]}>
        <TextInput
          accessibilityLabel={mode === "ask" ? "What do you want to know?" : "What should Claude do?"}
          autoFocus
          multiline
          scrollEnabled={false}
          placeholder={mode === "ask" ? "What do you want to know?" : "What should Claude change?"}
          placeholderTextColor={theme.muted}
          value={words}
          onChangeText={onWords}
          style={[styles.input, { color: theme.text }]}
        />
        {attached.length > 0 && (
          <View style={styles.chips}>
            {attached.map((a) => (
              <Pressable
                key={a.id}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${a.title}`}
                onPress={() => toggle(a)}
                style={[styles.chip, { backgroundColor: theme.claudeSoft }]}
              >
                <Text numberOfLines={1} style={[text.small, styles.shrink, { color: theme.claude, fontWeight: "600" }]}>
                  {a.title}
                </Text>
                <Icon name="x" size={14} color={theme.claude} />
              </Pressable>
            ))}
          </View>
        )}
      </View>
      {words === "" && attached.length === 0 && (
        <IdeaRow
          ideas={prIdeas(pr, openConversations(conversations, login), mode)}
          onPick={(idea) => {
            onWords(idea.words);
            onAttached(idea.attach);
          }}
        />
      )}
      {over > 0 && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          Too long by {over} characters. Remove something you attached, and ask about it next.
        </Text>
      )}
      <ModelChoice model={model} onModel={setModel} disabled={busy} />
      <View style={styles.hint}>
        <Icon name="shield-check" color={theme.muted} />
        <Text style={[text.small, styles.grow, { color: theme.muted }]}>
          {mode === "ask"
            ? `Claude only reads and changes nothing. Anyone who can see ${home.owner}/${home.repo} can read the answer in the run's log.`
            : `Runs in ${pr.head.owner}/${pr.head.repo}. You review the change before it reaches the PR.`}
        </Text>
      </View>

      {(quick.length > 0 || comments.length > 0) && <SectionTitle>Add what Claude should see</SectionTitle>}
      {quick.map((a) => (
        <Choice key={a.id} title={a.title} detail={a.id === "checks" ? `${a.text}. Claude also gets the error output.` : a.text} on={has(a.id)} onPress={() => toggle(a)} />
      ))}
      {comments.map(({ attachment: a, last }) => (
        <Choice key={a.id} title={a.title} when={timeAgo(last.at, now)} detail={a.title.startsWith(last.author.replace(/\[bot\]$/, "")) ? plainText(last.body) : `${last.author}: ${plainText(last.body)}`} on={has(a.id)} onPress={() => toggle(a)} />
      ))}

      {attached.length > 0 && (
        <>
          <TextButton
            label={preview ? "Hide what Claude gets" : "See exactly what Claude gets"}
            icon="eye"
            onPress={() => setPreview(!preview)}
          />
          {preview && (
            <Text selectable style={[text.small, styles.preview, { color: theme.text, backgroundColor: theme.raised }]}>
              {instruction}
            </Text>
          )}
        </>
      )}
    </Sheet>
  );
}

function Choice(props: { title: string; detail: string; when?: string; on: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: props.on }}
      onPress={props.onPress}
      style={[styles.choice, { backgroundColor: theme.card, borderColor: props.on ? theme.accent : theme.border }]}
    >
      <Icon name={props.on ? "check-circle-fill" : "circle"} size={20} color={props.on ? theme.accent : theme.muted} />
      <View style={styles.grow}>
        <View style={styles.choiceTop}>
          <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.text, fontWeight: "600" }]}>
            {props.title}
          </Text>
          {props.when && <Text style={[text.small, { color: theme.muted }]}>{props.when}</Text>}
        </View>
        <Text numberOfLines={2} style={[text.small, { color: theme.muted }]}>
          {props.detail}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  box: { borderWidth: 1.5, borderRadius: 24, padding: 14, gap: 12 },
  input: { minHeight: 110, fontSize: 18, lineHeight: 25, textAlignVertical: "top", padding: 0 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 999, paddingHorizontal: 12, minHeight: 34, maxWidth: "100%" },
  shrink: { flexShrink: 1 },
  hint: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
  grow: { flex: 1 },
  choice: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 20, padding: 12 },
  choiceTop: { flexDirection: "row", gap: 8 },
  preview: { borderRadius: 18, padding: 12, overflow: "hidden" },
});
