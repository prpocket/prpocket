import { StyleSheet, Text, View } from "react-native";

import { AgentMark } from "../AgentMark";
import { type MarkState, markOf } from "../mark";
import { AgentScope } from "../agent";
import { go } from "../go";
import { useTheme } from "../theme";
import { Avatar, Icon, Mark, PressCard, text } from "../ui";
import { BADGE_ICON, Badges } from "./Badges";
import { BADGE_LABEL, knownBadges, prState, runLabel, timeAgo } from "./logic";
import type { PrSummary } from "./types";

export function PrCard({ pr, now }: { pr: PrSummary; now: number }) {
  const theme = useTheme();
  const where = `${pr.owner}/${pr.repo} #${pr.number}`;
  const run = pr.activeRun ? runLabel(pr.activeRun) : null;
  const updated = timeAgo(pr.updatedAt, now);
  const author = pr.role === "reviewer" ? pr.author : undefined;
  const state = prState(pr.badges);
  // What blocks it matters more than that it isn't finished.
  const mark = state !== "open" ? { icon: BADGE_ICON[state], ...theme.badge[state] } : pr.draft ? { icon: "git-pull-request-draft" as const, ...theme.badge.stale } : { icon: "git-pull-request" as const, ...theme.open };
  const spoken = [pr.title, where, pr.draft && "draft", author && `opened by ${author}`, ...knownBadges(pr.badges).map((b) => BADGE_LABEL[b]), run, pr.muted && "notifications muted", `updated ${updated}`];

  return (
    <PressCard
      accessible
      accessibilityLabel={spoken.filter(Boolean).join(", ")}
      accessibilityHint="Opens the pull request"
      onPress={() => go({ pathname: "/pr/[id]", params: { id: pr.id } })}
      style={styles.card}
    >
      <Mark {...mark} />
      <View style={styles.words}>
        <View style={styles.row}>
          <Avatar login={pr.owner} size={16} />
          <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
            {pr.repo} #{pr.number}
          </Text>
          {pr.draft && <Text style={[text.small, { color: theme.muted, fontWeight: "600" }]}>Draft</Text>}
          {pr.muted && <Icon name="bell-slash" size={14} color={theme.muted} />}
          <Text style={[text.small, { color: theme.muted }]}>{updated}</Text>
        </View>
        <Text numberOfLines={3} style={[text.strong, { color: theme.text }]}>
          {pr.title}
        </Text>
        {author && (
          <View style={styles.row}>
            <Avatar login={author} size={16} />
            <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.muted }]}>
              Opened by {author}
            </Text>
          </View>
        )}
        {knownBadges(pr.badges).length > 0 && (
          <View style={styles.badges}>
            <Badges badges={pr.badges} />
          </View>
        )}
        {run && (
          <AgentScope agent={pr.activeRun?.agent}>
            <RunLine label={run} state={markOf(pr.activeRun!.state)} />
          </AgentScope>
        )}
      </View>
    </PressCard>
  );
}

function RunLine({ label, state }: { label: string; state: MarkState }) {
  const theme = useTheme();
  return (
    <View style={styles.row}>
      <AgentMark state={state} size={16} />
      <Text style={[text.small, { color: theme.agent, fontWeight: "600" }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", padding: 14 },
  words: { flex: 1, gap: 4 },
  badges: { paddingTop: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 6 },
  grow: { flex: 1 },
});
