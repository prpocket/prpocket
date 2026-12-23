import { router } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from "react-native";

import { go } from "../go";
import { Button } from "../Button";
import { Chip } from "../Segmented";
import { useTheme } from "../theme";
import { Icon, type IconName, openLink, text, TextButton } from "../ui";
import { timeAgo } from "./logic";
import { prSource } from "./source";
import { isNamedIn, TICKET_STATE, type TicketCard } from "./tickets";
import type { BoardPull, ProjectRef } from "./types";
import type { Tickets } from "./useTickets";

interface Props {
  project: ProjectRef;
  tickets: Tickets;
  /** The project's open pull requests, to see which tickets already have one. */
  pulls: readonly BoardPull[];
  now: number;
  onChangeJira: () => void;
}

/** What is not done in the project's Jira, newest first. */
export function TicketList({ project, tickets, pulls, now, onChangeJira }: Props) {
  const theme = useTheme();
  const [opening, setOpening] = useState<string | null>(null);
  const { page, error, busy, free } = tickets;
  const jira = page?.jira;
  const rows = (page?.tickets ?? []).map((ticket) => ({ ticket, hasPull: isNamedIn(ticket.key, pulls) })).filter((row) => !(free && row.hasPull));

  const open = async (key: string) => {
    setOpening(key);
    try {
      const { id } = await prSource.openTicket(project, key);
      go({ pathname: "/issue/[id]", params: { id } });
    } catch (e) {
      Alert.alert("Could not open it", e instanceof Error ? e.message : "Something went wrong.");
    }
    setOpening(null);
  };

  return (
    <View style={styles.list}>
      <View style={styles.chips}>
        <Chip label="Free to take" on={free} onPress={() => tickets.setFree(!free)} />
      </View>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
          <TextButton icon="sync" label="Try again" onPress={() => void tickets.reload()} />
        </>
      )}
      {rows.map(({ ticket, hasPull }) => (
        <TicketRow key={ticket.key} ticket={ticket} hasPull={hasPull} when={timeAgo(ticket.createdAt, now)} busy={opening === ticket.key} onPress={() => opening === null && void open(ticket.key)} />
      ))}
      {busy === "filter" && <ActivityIndicator color={theme.accent} style={styles.none} accessibilityLabel="Loading the tickets" />}
      {rows.length === 0 && busy !== "filter" && !error && (
        <Text style={[text.body, styles.middle, styles.none, { color: theme.muted }]}>{page?.next ? "None in the newest ones." : free ? "None right now." : "No open tickets."}</Text>
      )}
      {page?.next && (
        <>
          <Text style={[text.small, styles.middle, { color: theme.muted }]}>
            Looked at the {page.tickets.length} newest{page.total === undefined ? "" : ` of ${page.total}`}.
          </Text>
          <Button kind="quiet" label="Load more" busy={busy === "more"} disabled={busy !== null} onPress={tickets.more} />
        </>
      )}
      <View style={styles.source}>
        {jira && <TextButton link icon="link-external" color={theme.muted} label={`${jira.project} on ${jira.host}`} onPress={() => openLink(jira.url)} />}
        <TextButton label="Change" onPress={onChangeJira} />
      </View>
    </View>
  );
}

function TicketRow({ ticket, hasPull, when, busy, onPress }: { ticket: TicketCard; hasPull: boolean; when: string; busy: boolean; onPress: () => void }) {
  const theme = useTheme();
  const { key, title, state, assignee } = ticket;
  const [icon, who, strong]: [IconName, string, boolean] = hasPull ? ["git-pull-request", "Has a pull request", false] : assignee ? ["person", assignee, false] : ["person", "Free to take", true];
  const color = strong ? theme.accent : theme.muted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, key, TICKET_STATE[state], hasPull || !assignee ? who : `assigned to ${who}`, when].join(", ")}
      accessibilityHint="Opens the ticket"
      accessibilityState={{ busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.card, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
    >
      <View style={styles.row}>
        <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
          {key}
        </Text>
        {busy ? <ActivityIndicator color={theme.accent} /> : <Text style={[text.small, { color: theme.muted }]}>{when}</Text>}
      </View>
      <Text numberOfLines={3} style={[text.strong, { color: theme.text }]}>
        {title}
      </Text>
      <View style={styles.row}>
        <Text style={[text.small, { color: theme.muted }]}>{TICKET_STATE[state] ?? state}</Text>
        <Icon name={icon} size={13} color={color} />
        <Text numberOfLines={1} style={[text.small, styles.grow, { color, fontWeight: strong ? "600" : "400" }]}>
          {who}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  chips: { flexDirection: "row" },
  middle: { textAlign: "center" },
  none: { paddingVertical: 40 },
  card: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 14, gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  grow: { flex: 1 },
  source: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "center", columnGap: 24, minHeight: 44 },
});
