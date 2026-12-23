import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";

import { useAgent } from "../agent";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Avatar, Icon, text } from "../ui";
import { AssignedPicks } from "./AssignedPicks";
import { parseProject } from "./board";
import { pointedIn } from "./pointed";
import { Sheet } from "./Sheet";
import { useAssigned } from "./useAssigned";
import type { PointedLook } from "./usePointed";

/** Starts from a link, and asks which project a ticket belongs to when nothing says so. */
export function LinkSheet({ look, onClose }: { look: PointedLook; onClose: () => void }) {
  const { name: ai } = useAgent();
  const theme = useTheme();
  const assigned = useAssigned();
  const [link, setLink] = useState("");
  const [project, setProject] = useState("");
  const [wrong, setWrong] = useState<string | null>(null);
  const { pointed, busy = false, choose, open } = look;
  const error = wrong ?? look.error;

  const followLink = () => {
    const found = pointedIn(link);
    setWrong(found ? null : "This is no link to an issue, a pull request or a ticket. Copy the address from your browser.");
    if (found) void open(found);
  };
  const followProject = () => {
    const into = parseProject(project);
    setWrong(into ? null : "Write it as owner/name, or paste its GitHub address.");
    if (into && pointed) void open(pointed, into);
  };
  const input = (label: string, placeholder: string, value: string, onChange: (value: string) => void, onDone: () => void) => (
    <TextInput
      accessibilityLabel={label}
      // The keyboard would hide what is assigned.
      autoFocus={!choose && assigned.found?.items.length === 0}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="done"
      editable={!busy}
      placeholder={placeholder}
      placeholderTextColor={theme.muted}
      value={value}
      onChangeText={onChange}
      onSubmitEditing={() => value.trim() && onDone()}
      style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.accent }]}
    />
  );

  return (
    <Sheet title="Start from a ticket or issue" onClose={() => !busy && onClose()}>
      {error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {error}
        </Text>
      )}
      {error && pointed?.kind === "ticket" && !wrong && (
        <Text style={[text.small, { color: theme.muted }]}>PRPocket can only read a public Jira. For any other ticket, add a picture of it to your message and say what to do.</Text>
      )}
      {choose && pointed?.kind === "ticket" ? (
        <>
          <Text style={[text.body, { color: theme.text }]}>Which project on GitHub is {pointed.key} about? PRPocket remembers it for the next ticket.</Text>
          {choose.map((one) => (
            <Pressable
              key={`${one.owner}/${one.repo}`}
              accessibilityRole="button"
              disabled={busy}
              onPress={() => void open(pointed, one)}
              style={({ pressed }) => [styles.project, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border, opacity: busy ? 0.5 : 1 }]}
            >
              <Avatar login={one.owner} size={28} />
              <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
                {one.owner}/{one.repo}
              </Text>
              <Icon name="chevron-right" color={theme.muted} />
            </Pressable>
          ))}
          <Text style={[text.small, { color: theme.muted }]}>{choose.length > 0 ? "Another one:" : "It is added to your projects."}</Text>
          {input("Project, as owner and name, or a GitHub link", "owner/name or a GitHub link", project, setProject, followProject)}
          <Button label="Use this project" busy={busy} disabled={!project.trim()} onPress={followProject} />
        </>
      ) : (
        <>
          <AssignedPicks assigned={assigned} look={look} />
          <Text style={[text.body, { color: theme.text }]}>
            Paste a link to an issue or pull request on GitHub, or to a ticket in a public Jira. {ai} then works on that, and you can add pictures and say more.
          </Text>
          {input("Link to an issue, a pull request or a ticket", "https://github.com/owner/name/issues/12", link, setLink, followLink)}
          <Button label="Continue" busy={busy} disabled={!link.trim()} onPress={followLink} />
          <View style={styles.hint}>
            <Icon name="shield-check" color={theme.muted} />
            <Text style={[text.small, styles.grow, { color: theme.muted }]}>A new project is added to your list. Nothing on GitHub or in Jira changes.</Text>
          </View>
        </>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  grow: { flex: 1 },
  input: { minHeight: 50, borderWidth: 1.5, borderRadius: 25, paddingHorizontal: 14, paddingVertical: 0, fontSize: 16 },
  project: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 14 },
  hint: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 4 },
});
