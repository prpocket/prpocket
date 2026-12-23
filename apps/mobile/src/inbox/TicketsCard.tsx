import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Card, Icon, type IconName, openLink, text, TextButton } from "../ui";
import { prSource } from "./source";
import { type LinkedTicket, ticketFacts, type TicketInfo, type TicketState } from "./tickets";
import type { PrDetail } from "./types";

function StateIcon({ state }: { state?: TicketState }) {
  const theme = useTheme();
  const [name, color]: [IconName, string] = state === "done" ? ["check-circle-fill", theme.success] : state === "doing" ? ["dot-fill", theme.warning] : ["circle", theme.muted];
  return <Icon name={name} size={18} color={color} />;
}

/** The Jira tickets a pull request is about. Loaded after the page, and simply absent when there are none or it fails. */
export function TicketsCard({ pr: { id, headSha, updatedAt } }: { pr: Pick<PrDetail, "id" | "headSha" | "updatedAt"> }) {
  const theme = useTheme();
  const [tickets, setTickets] = useState<LinkedTicket[]>([]);
  useEffect(() => {
    let stopped = false;
    prSource.getPrTickets(id).then(
      (found) => {
        if (!stopped) setTickets(found.tickets);
      },
      () => {},
    );
    return () => {
      stopped = true;
    };
  }, [id, headSha, updatedAt]);
  if (tickets.length === 0) return null;
  return (
    <Card>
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
          <Icon name="link-external" color={theme.muted} />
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
});
