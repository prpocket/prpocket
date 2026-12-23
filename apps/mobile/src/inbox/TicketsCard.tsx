import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Card, Icon, type IconName, openLink, text, TextButton } from "../ui";
import { knownNow } from "./remember";
import { prSource } from "./source";
import { type LinkedTicket, ticketFacts, type TicketInfo, type TicketState } from "./tickets";
import type { PrDetail } from "./types";

function StateIcon({ state }: { state?: TicketState }) {
  const theme = useTheme();
  const [name, color]: [IconName, string] = state === "done" ? ["check-circle-fill", theme.success] : state === "doing" ? ["dot-fill", theme.warning] : ["circle", theme.muted];
  return <Icon name={name} size={18} color={color} />;
}

/** Jira is slow to answer, and a ticket seldom moves while its pull request doesn't. */
const RECENT_MS = 5 * 60_000;

/** The Jira tickets a pull request is about: at once when they were read before. Absent when there are none or it fails. */
export function TicketsCard({ pr: { id, headSha, updatedAt } }: { pr: Pick<PrDetail, "id" | "headSha" | "updatedAt"> }) {
  const theme = useTheme();
  const [known] = useState(knownNow);
  const [tickets, setTickets] = useState<LinkedTicket[]>(() => known.tickets.get(id)?.value.list ?? []);
  const version = `${headSha} ${updatedAt}`;
  useEffect(() => {
    let stopped = false;
    const asked = Date.now();
    const seen = known.tickets.get(id);
    // One without a title could not be read.
    if (seen?.value.version === version && asked - seen.at < RECENT_MS && seen.value.list.every((t) => t.title)) return;
    prSource.getPrTickets(id).then(
      (found) => {
        known.tickets.set(id, { list: found.tickets, version }, asked);
        if (!stopped) setTickets(found.tickets);
      },
      () => {},
    );
    return () => {
      stopped = true;
    };
  }, [known, id, version]);
  if (tickets.length === 0) return null;
  return (
    <Card>
      <View style={[styles.jira, { backgroundColor: theme.badge.needs_reply.background }]}>
        <Icon name="bookmark" size={13} color={theme.badge.needs_reply.text} />
        <Text accessibilityRole="header" style={[styles.jiraText, { color: theme.badge.needs_reply.text }]}>
          {tickets.length === 1 ? "Jira ticket" : `${tickets.length} Jira tickets`}
        </Text>
      </View>
      {tickets.map((ticket) => (
        <Pressable
          key={ticket.url}
          accessibilityRole="link"
          accessibilityLabel={[ticket.key, ticket.title, ticketFacts(ticket)].filter(Boolean).join(", ")}
          accessibilityHint="Opens Jira"
          onPress={() => openLink(ticket.url)}
          style={styles.row}
        >
          <StateIcon state={ticket.state} />
          <View style={styles.grow}>
            <Text numberOfLines={2} style={[ticket.main ? text.strong : text.body, { color: theme.text }]}>
              {ticket.key}
              {ticket.title ? `: ${ticket.title}` : ""}
            </Text>
            <Text style={[text.small, { color: theme.muted }]}>{ticketFacts(ticket)}</Text>
          </View>
          <View style={styles.open}>
            <Text style={[text.small, { color: theme.accent, fontWeight: "600" }]}>Open</Text>
            <Icon name="link-external" color={theme.accent} />
          </View>
        </Pressable>
      ))}
    </Card>
  );
}

/** Where a ticket stands, on its own page. */
export function TicketStatus({ ticket, url }: { ticket: TicketInfo; url: string }) {
  const theme = useTheme();
  return (
    <>
      <View style={styles.row}>
        {ticket.state && <StateIcon state={ticket.state} />}
        <Text style={[text.small, styles.grow, { color: theme.muted }]}>{ticket.state && ticketFacts(ticket)}</Text>
        <TextButton link icon="link-external" label="Open in Jira" onPress={() => openLink(url)} />
      </View>
      {ticket.problem && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {ticket.problem} Pull down to try again.
        </Text>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 },
  grow: { flex: 1 },
  jira: { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", gap: 5, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 999 },
  jiraText: { fontSize: 13, fontWeight: "600" },
  open: { flexDirection: "row", alignItems: "center", gap: 5 },
});
