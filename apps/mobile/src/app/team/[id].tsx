import { router, Stack, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../Button";
import { go } from "../../go";
import { Dock } from "../../inbox/DockBar";
import { Bubble } from "../../inbox/EarlierTurns";
import { setGone } from "../../inbox/gone";
import { plainText } from "../../inbox/logic";
import { RunAboutLink } from "../../inbox/RunExtras";
import { prSource } from "../../inbox/source";
import { useSeenNews } from "../../inbox/useNews";
import { PageScroll, Screen } from "../../page";
import { CheckOutput } from "../../team/CheckOutput";
import { PartBadge } from "../../team/PartBadge";
import { PlanSheet } from "../../team/PlanSheet";
import { atWork, checkLabel, resultOf, teamLabel, teamNote, type TeamView, turnsOf } from "../../team/team";
import { Track } from "../../team/Track";
import { TurnCard } from "../../team/TurnCard";
import { useTeam } from "../../team/useTeam";
import { useTheme } from "../../theme";
import { Card, Icon, SectionTitle, text, TextButton } from "../../ui";

/** A team at work: who does what right now, the plan to approve, and what came of it. */
export default function TeamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Team key={id} id={id} />;
}

function Team({ id }: { id: string }) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const { team, error, busy, load, act } = useTeam(id, signOut);
  const [editing, setEditing] = useState(false);
  const working = team?.state === "working";
  // Again for each time it comes to need the user while they look.
  useSeenNews("teamId", team && !working ? team.id : undefined, team ? Date.parse(team.updatedAt) : undefined);

  if (!team) {
    return (
      <Screen>
        <View style={styles.center}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.muted }]}>
                {error}
              </Text>
              <Button icon="sync" label="Try again" onPress={() => void load()} />
            </>
          ) : (
            <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading the team" />
          )}
        </View>
      </Screen>
    );
  }

  const { state, change, problem, prId, about } = team;
  const over = state === "done" || state === "stopped";
  const waits = over && change?.state === "staged";
  const turns = turnsOf(team).reverse();
  const [now, ...before] = turns;
  const stop = () =>
    Alert.alert("Stop the team?", change?.state === "staged" ? "What works now is stopped. The change so far is kept, for you to read." : "What works now is stopped. Nothing is pushed.", [
      { text: "Keep going", style: "cancel" },
      { text: "Stop", style: "destructive", onPress: () => void act("stop", () => prSource.stopTeam(id)) },
    ]);
  // Gone at once, and back when the server refuses.
  const remove = () => {
    setGone(id, true);
    router.back();
    prSource.deleteTeam(id).catch((e: unknown) => {
      setGone(id, false);
      Alert.alert("Could not delete it", `${e instanceof Error ? e.message : "Something went wrong."} It is back in your list.`);
    });
  };
  const confirmRemove = () =>
    Alert.alert("Delete this team?", "PRPocket forgets what you asked and what the team said. Nothing changes on GitHub, where the logs stay. This can't be undone.", [
      { text: "Keep", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: remove },
    ]);

  return (
    <Screen working={working} agent={atWork(team)}>
      <Stack.Screen options={{ title: "Team" }} />
      <PageScroll contentContainerStyle={styles.content}>
        <RunAboutLink run={{ about, prId }} />
        <Card>
          <Track team={team} />
          <View style={styles.headline}>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[styles.big, { color: theme.text }]}>
              {teamLabel(team)}
            </Text>
            <Text style={[text.small, styles.middle, { color: state === "paused" ? theme.text : theme.muted }]}>{plainText(teamNote(team))}</Text>
            {!over && team.rounds > 0 && (
              <Text style={[text.small, { color: theme.muted, fontWeight: "600" }]}>
                Round {team.rounds} of {team.maxRounds} of fixes
              </Text>
            )}
          </View>
        </Card>
        {error && !editing && (
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
        )}
        {over && <Result team={team} />}
        {state === "paused" && problem?.code === "setup_incomplete" && (
          <TextButton icon="tools" label="Open the setup" onPress={() => go({ pathname: "/setup/[id]", params: { id: prId, ...(about.kind === "issue" ? { issue: "1" } : {}) } })} />
        )}
        {state === "paused" && problem?.code === "unauthenticated" && <TextButton icon="sign-in" label="Sign in again" onPress={() => void signOut()} />}

        {over && turns.length > 0 && <SectionTitle>Who did what</SectionTitle>}
        {/* The plan shows whole: it must be read before it is approved. */}
        {now && <TurnCard key={now.key} turn={now} lines={state === "plan" ? Infinity : over ? 3 : 8} known={problem?.message} />}
        {!over && before.length > 0 && <SectionTitle>Before that</SectionTitle>}
        {before.map((turn) => (
          <TurnCard key={turn.key} turn={turn} lines={3} known={problem?.message} />
        ))}

        <SectionTitle>What you asked</SectionTitle>
        <Bubble value={team.task} />
        {team.references !== undefined && (
          <Text style={[text.small, styles.note, { color: theme.muted }]}>
            {over ? "Your pictures went along. PRPocket has deleted them." : "Your pictures go to everyone in the team. PRPocket deletes them when the team is done, and after a day at the latest."}
          </Text>
        )}
        <View style={styles.end}>
          {!over && <TextButton icon="stop" color={theme.danger} label={busy === "stop" ? "Stopping…" : "Stop the team"} disabled={busy !== null} onPress={stop} />}
          {over && !waits && <TextButton icon="trash" color={theme.danger} label="Delete" onPress={confirmRemove} />}
        </View>
      </PageScroll>

      {state === "plan" && (
        <Dock row>
          <Button kind="quiet" icon="pencil" label="Edit" fill disabled={busy !== null} onPress={() => setEditing(true)} />
          <Button icon="check" label="Approve" fill busy={busy === "approve"} disabled={busy !== null} onPress={() => void act("approve", () => prSource.approveTeam(id))} />
        </Dock>
      )}
      {state === "paused" && (
        <Dock>
          <Button icon="sync" label="Try again" busy={busy === "again"} disabled={busy !== null} onPress={() => void act("again", () => prSource.retryTeam(id))} />
        </Dock>
      )}
      {waits && (
        <Dock>
          <Button icon="file-diff" label="Read the change" onPress={() => go({ pathname: "/run/[id]", params: { id: change.runId, ...(change.branch ? { branch: change.branch } : {}) } })} />
        </Dock>
      )}
      {editing && state === "plan" && (
        <PlanSheet
          plan={team.plan ?? ""}
          busy={busy !== null}
          error={error}
          onClose={() => setEditing(false)}
          onApprove={async (plan) => {
            if (await act("approve", () => prSource.approveTeam(id, plan))) setEditing(false);
          }}
        />
      )}
    </Screen>
  );
}

/** What the machine and the Reviewer found in the end, and what is left to do. */
function Result({ team }: { team: TeamView }) {
  const theme = useTheme();
  const { check, verdict, reviewed } = resultOf(team);
  if (!check && !reviewed) return null;
  const broken = check?.state === "failed" && !check.older;
  const points = verdict?.points ?? [];
  return (
    <Card>
      {check && (
        <View accessible style={styles.row}>
          <PartBadge part="tester" state={broken ? "failed" : check.state === "passed" ? "done" : "stopped"} size={36} />
          <Text style={[text.strong, styles.grow, { color: theme.text }]}>{checkLabel(check)}</Text>
        </View>
      )}
      {broken && check.output && <CheckOutput value={check.output} />}
      {reviewed && (
        <View accessible style={styles.row}>
          <PartBadge part="reviewer" agent={team.helpers.reviewer ?? undefined} state={verdict?.ready ? "done" : verdict ? "failed" : "stopped"} size={36} />
          <Text style={[text.strong, styles.grow, { color: theme.text }]}>
            {verdict?.ready ? "The Reviewer found nothing to fix" : verdict ? "The Reviewer would still fix this" : "The Reviewer gave no clear verdict"}
          </Text>
        </View>
      )}
      {points.length > 0 && (
        <View style={[styles.notice, { backgroundColor: theme.notice }]}>
          {points.map((point, i) => (
            <View key={i} style={styles.point}>
              <Icon name="dot-fill" size={14} color={theme.onNotice} />
              <Text selectable style={[text.small, styles.grow, { color: theme.onNotice }]}>
                {plainText(point)}
              </Text>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  content: { padding: 14, gap: 12, paddingBottom: 28 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  middle: { textAlign: "center" },
  headline: { alignItems: "center", gap: 4, paddingTop: 6 },
  big: { fontSize: 21, lineHeight: 27, fontWeight: "800", letterSpacing: -0.3, textAlign: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: 12 },
  grow: { flex: 1 },
  notice: { borderRadius: 18, padding: 12, gap: 6 },
  point: { flexDirection: "row", gap: 8, paddingTop: 2 },
  note: { paddingHorizontal: 4 },
  end: { alignItems: "center", paddingTop: 10, minHeight: 44 },
});
