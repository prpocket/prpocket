import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useTheme } from "../theme";
import { Avatar, Icon, type IconName, text } from "../ui";
import { explain, peopleToOffer, type Person } from "./manage";
import { SearchBox } from "./SearchBox";
import { prSource } from "./source";
import type { ProjectRef } from "./types";

/** One person, with what tapping does. */
export function PersonRow({ person, icon, hint, disabled, onPress }: { person: Person; icon?: IconName; hint: string; disabled: boolean; onPress?: () => void }) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? "button" : "text"}
      accessibilityLabel={person.name ? `${person.login}, ${person.name}` : person.login}
      accessibilityHint={onPress && hint}
      accessibilityState={{ disabled }}
      disabled={disabled || !onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
    >
      <Avatar login={person.login} size={28} />
      <Text numberOfLines={1} style={[text.body, styles.grow, { color: theme.text }]}>
        {person.login}
        {person.name && <Text style={{ color: theme.muted }}> {person.name}</Text>}
      </Text>
      {icon && <Icon name={icon} size={18} color={theme.muted} />}
    </Pressable>
  );
}

interface Props {
  project: ProjectRef;
  /** Offered on top, until something is searched for. */
  first: Person[];
  /** Logins that are on the list already. */
  taken: string[];
  hint: string;
  disabled: boolean;
  onPick: (login: string) => void;
}

/** Finds someone among the people GitHub lets work on the project. */
export function PeoplePicker({ project: { owner, repo }, first, taken, hint, disabled, onPick }: Props) {
  const theme = useTheme();
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; people: Person[]; error?: string } | null>(null);

  useEffect(() => {
    let stopped = false;
    const show = (people: Person[], error?: string) => !stopped && setFound({ query, people, error });
    // Not a request for every letter.
    const timer = setTimeout(() => prSource.findPeople({ owner, repo }, query).then(({ people }) => show(people), (e) => show([], explain(e, false))), query ? 350 : 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [owner, repo, query]);

  const loading = found?.query !== query;
  const offered = peopleToOffer(query.trim() ? [] : first, loading ? [] : found.people, taken);
  return (
    <View style={styles.all}>
      <SearchBox value={query} onChange={setQuery} placeholder="Name on GitHub" />
      {offered.map((person) => (
        <PersonRow key={person.login} person={person} icon="plus" hint={hint} disabled={disabled} onPress={() => onPick(person.login)} />
      ))}
      {loading && <ActivityIndicator color={theme.accent} accessibilityLabel="Searching" />}
      {!loading && found.error && (
        <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
          {found.error}
        </Text>
      )}
      {!loading && !found.error && offered.length === 0 && <Text style={[text.small, { color: theme.muted }]}>Nobody else found. Only people on the project&apos;s team can be picked.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  all: { gap: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 48, borderWidth: StyleSheet.hairlineWidth, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  grow: { flex: 1 },
});
