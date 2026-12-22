import { router, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../auth/AuthProvider";
import { Button } from "../../Button";
import { AskSheet } from "../../inbox/AskSheet";
import { Badges } from "../../inbox/Badges";
import { ClaudeBar } from "../../inbox/ClaudeBar";
import { ApiError } from "../../inbox/http";
import { type Attachment, attachComment, canUpdateBranch, CHECK_LABEL, plainText, REVIEW_LABEL, RUN_LABEL, sortChecks, timeAgo } from "../../inbox/logic";
import { prSource } from "../../inbox/source";
import type { PrCheck, PrDetail, PrThread, Reviewer, RunView } from "../../inbox/types";
import { UpdateBranch } from "../../inbox/UpdateBranch";
import { useRun } from "../../inbox/useRun";
import { MONO, type Theme, useTheme } from "../../theme";
import { Avatar, Card, Icon, type IconName, openLink, SectionTitle, text, TextButton } from "../../ui";

type Tab = "Overview" | "Comments" | "Checks";

export default function PrScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const { signOut } = useAuth();
  const [pr, setPr] = useState<{ detail: PrDetail; now: number } | null>(null);
  const [run, setRun] = useState<RunView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>("Overview");
  const [asking, setAsking] = useState(false);
  const [words, setWords] = useState("");
  const [attached, setAttached] = useState<Attachment[]>([]);
  useRun(run, setRun);

  const load = useCallback(async () => {
    try {
      const detail = await prSource.get(id);
      setPr({ detail, now: Date.now() });
      setRun(detail.latestRun ?? null);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      const gone = e instanceof ApiError && e.code === "not_found";
      setError(gone ? "This pull request is no longer open." : e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setRefreshing(false);
    }
  }, [id, signOut]);

  // Also on the way back from the changes or setup page, where things may have moved.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  if (!pr) {
    return (
      <View style={[styles.center, { backgroundColor: theme.background }]}>
        <Stack.Screen options={{ title: "" }} />
        {error ? (
          <>
            <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.danger }]}>
              {error}
            </Text>
            <Button
              label="Try again"
              onPress={() => {
                setError(null);
                void load();
              }}
            />
          </>
        ) : (
          <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading pull request" />
        )}
      </View>
    );
  }

  const { detail, now } = pr;
  const failed = detail.checks.filter((c) => c.state === "failed").length;
  const ask = (thread: PrThread) => {
    const a = attachComment(thread);
    setAttached((list) => (list.some((x) => x.id === a.id) ? list : [...list, a]));
    setAsking(true);
  };

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          title: `#${detail.number}`,
          headerRight: () => (
            <Pressable accessibilityRole="link" accessibilityLabel="Open on GitHub" hitSlop={12} onPress={() => openLink(detail.url)} style={styles.headerIcon}>
              <Icon name="mark-github" size={22} color={theme.accent} />
            </Pressable>
          ),
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={theme.accent}
            onRefresh={() => {
              setRefreshing(true);
              void load();
            }}
          />
        }
      >
        {error && (
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
        )}
        <View style={styles.row}>
          <Avatar login={detail.owner} size={22} />
          <Text style={[text.small, { color: theme.muted }]}>
            {detail.owner}/{detail.repo} · {timeAgo(detail.updatedAt, now)}
          </Text>
        </View>
        <Text accessibilityRole="header" style={[text.title, { color: theme.text }]}>
          {detail.title}
        </Text>
        <Badges badges={detail.badges} />

        <View accessibilityRole="tablist" style={[styles.tabs, { backgroundColor: theme.raised }]}>
          {(["Overview", "Comments", "Checks"] as const).map((name) => {
            const on = name === tab;
            const count = name === "Comments" ? detail.threads.length : name === "Checks" ? detail.checks.length : 0;
            return (
              <Pressable
                key={name}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setTab(name)}
                style={[styles.tab, on && { backgroundColor: theme.card }]}
              >
                <Text style={[text.small, { color: on ? theme.text : theme.muted, fontWeight: "600" }]}>
                  {name}
                  {count > 0 ? ` ${count}` : ""}
                </Text>
                {name === "Checks" && failed > 0 && <View style={[styles.dot, { backgroundColor: theme.danger }]} />}
              </Pressable>
            );
          })}
        </View>

        {tab !== "Comments" && canUpdateBranch(detail, run) && <UpdateBranch pr={detail} onUpdated={load} />}
        {detail.setup.ready && detail.setup.outdated && (
          <TextButton
            label="A better Claude workflow is available. Update"
            icon="zap"
            onPress={() => router.push({ pathname: "/setup/[id]", params: { id: detail.id } })}
          />
        )}
        {tab === "Overview" && <Overview pr={detail} run={run} />}
        {tab === "Comments" &&
          (detail.threads.length === 0 ? (
            <Empty icon="comment" label="No comments yet" />
          ) : (
            // Newest first: that is what needs an answer.
            [...detail.threads].reverse().map((t) => <Comment key={t.id} thread={t} now={now} onAsk={detail.setup.ready ? () => ask(t) : undefined} />)
          ))}
        {tab === "Checks" &&
          (detail.checks.length === 0 ? <Empty icon="checklist" label="No checks reported" /> : <Checks checks={detail.checks} />)}
      </ScrollView>

      <ClaudeBar pr={detail} run={run} onAsk={() => setAsking(true)} />
      {asking && (
        <AskSheet
          pr={detail}
          now={now}
          words={words}
          attached={attached}
          onWords={setWords}
          onAttached={setAttached}
          onClose={() => setAsking(false)}
          onStarted={(started) => {
            setRun(started);
            setAsking(false);
            setWords("");
            setAttached([]);
          }}
        />
      )}
    </View>
  );
}

const reviewLook = (state: Reviewer["state"], theme: Theme): [IconName, string] =>
  state === "approved" ? ["check-circle-fill", theme.success]
  : state === "changes_requested" ? ["file-diff", theme.danger]
  : state === "requested" ? ["hourglass", theme.warning]
  : ["comment", theme.muted];

function Overview({ pr, run }: { pr: PrDetail; run: RunView | null }) {
  const theme = useTheme();
  const description = plainText(pr.body);
  const finished = run && (run.state === "failed" || run.state === "confirmed") ? run : null;
  return (
    <>
      {finished && (
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/run/[id]", params: { id: finished.id, branch: pr.head.branch } })}>
          <Card>
            <View style={styles.row}>
              <Icon name={finished.state === "confirmed" ? "check-circle-fill" : "alert"} color={finished.state === "confirmed" ? theme.success : theme.warning} />
              <Text style={[text.strong, styles.grow, { color: theme.text }]}>Last Claude run: {RUN_LABEL[finished.state].toLowerCase()}</Text>
              <Icon name="chevron-right" color={theme.muted} />
            </View>
            <Text numberOfLines={3} style={[text.small, { color: theme.muted }]}>
              {plainText(finished.reason ?? finished.instruction)}
            </Text>
          </Card>
        </Pressable>
      )}

      <SectionTitle count={pr.reviewers.length}>Reviewers</SectionTitle>
      <Card>
        {pr.reviewers.length === 0 && <Text style={[text.small, { color: theme.muted }]}>Nobody has reviewed this yet.</Text>}
        {pr.reviewers.map((r) => {
          const [icon, color] = reviewLook(r.state, theme);
          return (
            <View key={r.login} style={styles.row}>
              <Avatar login={r.login} size={30} />
              <Text numberOfLines={1} style={[text.body, styles.grow, { color: theme.text }]}>
                {r.login.replace(/\[bot\]$/, "")}
                {r.isBot && <Text style={{ color: theme.muted }}> bot</Text>}
              </Text>
              <Icon name={icon} color={color} />
              <Text style={[text.small, { color, fontWeight: "600" }]}>{REVIEW_LABEL[r.state] ?? r.state}</Text>
            </View>
          );
        })}
      </Card>

      <SectionTitle>Description</SectionTitle>
      <Card>
        {description ? <LongText value={description} /> : <Text style={[text.small, { color: theme.muted }]}>No description.</Text>}
        <View style={[styles.branches, { borderColor: theme.border }]}>
          <Icon name="git-branch" color={theme.muted} />
          <Text style={[styles.mono, styles.grow, { color: theme.muted }]}>
            {pr.head.branch} → {pr.baseBranch}
          </Text>
        </View>
      </Card>
    </>
  );
}

function Checks({ checks }: { checks: PrCheck[] }) {
  const theme = useTheme();
  const look: Record<PrCheck["state"], [IconName, string]> = {
    failed: ["x-circle-fill", theme.danger],
    waiting_approval: ["hourglass", theme.warning],
    running: ["sync", theme.accent],
    passed: ["check-circle-fill", theme.success],
  };
  return (
    <Card>
      {sortChecks(checks).map((check, i) => {
        const [icon, color] = look[check.state] ?? ["question", theme.muted];
        return (
          <Pressable
            key={`${check.name}-${i}`}
            accessibilityRole="link"
            accessibilityLabel={`${check.name}, ${CHECK_LABEL[check.state] ?? check.state}`}
            onPress={() => openLink(check.url)}
            style={[styles.row, styles.tall]}
          >
            <Icon name={icon} size={18} color={color} />
            <Text style={[text.body, styles.grow, { color: theme.text }]}>{check.name}</Text>
            {check.state !== "passed" && <Text style={[text.small, { color, fontWeight: "600" }]}>{CHECK_LABEL[check.state] ?? check.state}</Text>}
          </Pressable>
        );
      })}
    </Card>
  );
}

function Empty({ icon, label }: { icon: IconName; label: string }) {
  const theme = useTheme();
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={28} color={theme.muted} />
      <Text style={[text.body, { color: theme.muted }]}>{label}</Text>
    </View>
  );
}

const PREVIEW_LINES = 7;

function LongText({ value }: { value: string }) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  const long = value.length > 280 || value.split("\n").length > PREVIEW_LINES;
  return (
    <>
      <Text selectable style={[text.body, { color: theme.text }]} numberOfLines={expanded ? undefined : PREVIEW_LINES}>
        {value}
      </Text>
      {long && <TextButton label={expanded ? "Show less" : "Show more"} onPress={() => setExpanded(!expanded)} />}
    </>
  );
}

function Comment({ thread, now, onAsk }: { thread: PrThread; now: number; onAsk?: () => void }) {
  const theme = useTheme();
  return (
    <Card>
      <View style={styles.row}>
        <Avatar login={thread.author || "ghost"} size={30} />
        <Text numberOfLines={1} style={[text.strong, styles.grow, { color: theme.text }]}>
          {thread.author.replace(/\[bot\]$/, "") || "deleted user"}
          {thread.isBot && <Text style={{ color: theme.muted, fontWeight: "400" }}> bot</Text>}
        </Text>
        <Text style={[text.small, { color: theme.muted }]}>{timeAgo(thread.at, now)}</Text>
      </View>
      {thread.path && (
        <Text style={[styles.mono, styles.path, { color: theme.muted, backgroundColor: theme.raised }]}>
          {thread.path}
          {thread.line ? `:${thread.line}` : ""}
        </Text>
      )}
      <LongText value={plainText(thread.body) || "(no readable text)"} />
      <View style={[styles.row, styles.spread]}>
        {onAsk ? <TextButton label="Ask Claude" icon="sparkle-fill" onPress={onAsk} /> : <View />}
        <TextButton link label="Reply on GitHub" icon="reply" color={theme.muted} onPress={() => openLink(thread.url)} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  middle: { textAlign: "center" },
  content: { padding: 16, gap: 12, paddingBottom: 28 },
  headerIcon: { paddingHorizontal: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  tall: { minHeight: 36 },
  spread: { justifyContent: "space-between" },
  grow: { flex: 1 },
  tabs: { flexDirection: "row", borderRadius: 12, padding: 3, marginTop: 4 },
  tab: { flex: 1, minHeight: 38, borderRadius: 10, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center" },
  dot: { width: 7, height: 7, borderRadius: 4 },
  branches: { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  mono: { fontFamily: MONO, fontSize: 13, lineHeight: 18 },
  path: { alignSelf: "flex-start", borderRadius: 6, overflow: "hidden", paddingHorizontal: 8, paddingVertical: 3 },
  empty: { alignItems: "center", gap: 10, paddingVertical: 48 },
});
