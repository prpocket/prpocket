import { Redirect, router, Stack, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, SectionList, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../../../auth/AuthProvider";
import { Button } from "../../../Button";
import { FileHeader, Line, OPEN_LINES } from "../../../inbox/Diff";
import { Dock, DockBar } from "../../../inbox/DockBar";
import { ApiError } from "../../../inbox/http";
import { type DiffLine, parsePatch } from "../../../inbox/logic";
import { REVIEW_ACTION } from "../../../inbox/review";
import { type Draft, ReviewSheet } from "../../../inbox/ReviewSheet";
import { prSource } from "../../../inbox/source";
import type { PrDetail, PrFiles, ReviewEvent } from "../../../inbox/types";
import { useTheme } from "../../../theme";
import { Icon, openLink, text, TextButton } from "../../../ui";

/** With more files than this, all start closed. */
const HANDFUL = 5;
const NO_DRAFT: Draft = { event: null, body: "" };

/** The lines of every open file, by path. Closed files are not parsed. */
function openAtFirst({ files }: PrFiles): Map<string, DiffLine[]> {
  const open = new Map<string, DiffLine[]>();
  if (files.length > HANDFUL) return open;
  for (const { path, patch } of files) {
    const lines = patch ? parsePatch(patch) : [];
    if (lines.length > 0 && lines.length <= OPEN_LINES) open.set(path, lines);
  }
  return open;
}

/** Everything a pull request changes, and for someone else's, the way to review it. */
export default function FilesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { session, signOut } = useAuth();
  // Loaded here, never taken from the link that opened the page: a review must name the PR it goes to.
  const [pr, setPr] = useState<PrDetail | null>(null);
  const [prError, setPrError] = useState<string | null>(null);
  const [files, setFiles] = useState<PrFiles | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Map<string, DiffLine[]>>(new Map());
  const [draft, setDraft] = useState(NO_DRAFT);
  const [writing, setWriting] = useState(false);
  const [posted, setPosted] = useState<{ event: ReviewEvent; url: string } | null>(null);

  const explain = useCallback(
    (e: unknown): string => {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      return e instanceof Error ? e.message : "Something went wrong.";
    },
    [signOut],
  );
  const loadFiles = useCallback(
    () =>
      prSource.getFiles(id).then(
        (next) => {
          setFiles(next);
          setOpen(openAtFirst(next));
          setError(null);
        },
        (e) => setError(explain(e)),
      ),
    [id, explain],
  );
  const loadPr = useCallback(
    () =>
      prSource.get(id).then(
        (next) => {
          setPr(next);
          setPrError(null);
        },
        (e) => setPrError(explain(e)),
      ),
    [id, explain],
  );
  useEffect(() => {
    void loadFiles();
    void loadPr();
  }, [loadFiles, loadPr]);

  const reload = () => {
    setWriting(false);
    setFiles(null);
    setError(null);
    void loadFiles();
    void loadPr();
  };

  const sections = useMemo(() => (files?.files ?? []).map((file) => ({ key: file.path, file, data: open.get(file.path) ?? [] })), [files, open]);
  const toggle = (path: string, patch: string) =>
    setOpen((now) => {
      const next = new Map(now);
      if (!next.delete(path)) next.set(path, parsePatch(patch));
      return next;
    });

  // This page isn't behind the guard in _layout.tsx.
  if (!session) return <Redirect href="/sign-in" />;

  const total = (key: "additions" | "deletions") => files?.files.reduce((sum, f) => sum + f[key], 0) ?? 0;
  const reviewing = pr?.role === "reviewer";

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen options={{ title: pr ? `Changes in #${pr.number}` : "Changes" }} />
      {!files ? (
        <View style={styles.center}>
          {error ? (
            <>
              <Text accessibilityRole="alert" style={[text.body, styles.middle, { color: theme.danger }]}>
                {error}
              </Text>
              <Button label="Try again" onPress={reload} />
              {pr && <TextButton link label="Read it on GitHub" icon="link-external" onPress={() => openLink(`${pr.url}/files`)} />}
            </>
          ) : (
            <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading changes" />
          )}
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(_, index) => String(index)}
          stickySectionHeadersEnabled
          initialNumToRender={25}
          windowSize={9}
          contentContainerStyle={[styles.content, { paddingBottom: reviewing ? 20 : insets.bottom + 20 }]}
          ListHeaderComponent={
            <View style={styles.summary}>
              <Text style={[text.strong, { color: theme.text }]}>
                {files.files.length}
                {files.truncated ? "+" : ""} {files.files.length === 1 && !files.truncated ? "file" : "files"} changed{"  "}
                <Text style={{ color: theme.success }}>+{total("additions")}</Text> <Text style={{ color: theme.danger }}>−{total("deletions")}</Text>
              </Text>
              {files.truncated && (
                <View style={[styles.notice, { backgroundColor: theme.notice }]}>
                  <Text style={[text.small, { color: theme.onNotice }]}>This pull request is too large to show in full. The rest is on GitHub.</Text>
                  <TextButton link label="Open the full change" icon="link-external" color={theme.onNotice} onPress={() => openLink(files.url)} />
                </View>
              )}
            </View>
          }
          ListEmptyComponent={<Text style={[text.body, styles.middle, { color: theme.muted }]}>No files changed.</Text>}
          renderSectionHeader={({ section: { file, data } }) => {
            const { path, patch } = file;
            return (
              // The background hides the lines that scroll behind the rounded corners.
              <View style={[styles.headerSpace, { backgroundColor: theme.background }]}>
                <View style={[styles.file, data.length > 0 && styles.fileOpen, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <FileHeader file={file} open={data.length > 0} onToggle={patch ? () => toggle(path, patch) : undefined} />
                  {!patch && (
                    <View style={styles.noPatch}>
                      <Text style={[text.small, { color: theme.muted }]}>Nothing to show here: the file is too large, not text, or only moved.</Text>
                      <TextButton link label="See it on GitHub" icon="link-external" onPress={() => openLink(files.url)} />
                    </View>
                  )}
                </View>
              </View>
            );
          }}
          renderItem={({ item, index, section }) => (
            <View style={[styles.line, index === section.data.length - 1 && styles.lastLine, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <Line line={item} wrap />
            </View>
          )}
        />
      )}

      {posted ? (
        <Dock>
          <View style={styles.row}>
            <Icon name="check-circle-fill" size={20} color={theme.success} />
            <Text accessibilityLiveRegion="polite" style={[text.strong, styles.grow, { color: theme.text }]}>
              {REVIEW_ACTION[posted.event].done}
            </Text>
            <TextButton link label="See it" icon="link-external" onPress={() => openLink(posted.url)} />
          </View>
          {/* The pull request loads again when it comes back into view. */}
          <Button label="Back to the pull request" onPress={() => (router.canGoBack() ? router.back() : router.replace({ pathname: "/pr/[id]", params: { id } }))} />
        </Dock>
      ) : files && reviewing ? (
        <DockBar solid icon="code-review" label="Write your review" hint="Approve, request changes or comment" onPress={() => setWriting(true)} />
      ) : files && prError && !pr ? (
        <Dock>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {prError}
          </Text>
          <TextButton label="Try again" icon="sync" onPress={() => void loadPr()} />
        </Dock>
      ) : null}
      {writing && pr && files && (
        <ReviewSheet
          pr={pr}
          files={files}
          draft={draft}
          onDraft={setDraft}
          onClose={() => setWriting(false)}
          onReload={reload}
          onPosted={(event, url) => {
            setWriting(false);
            setDraft(NO_DRAFT);
            setPosted({ event, url });
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 },
  middle: { textAlign: "center" },
  content: { paddingHorizontal: 14 },
  summary: { gap: 12, paddingTop: 14, paddingHorizontal: 4 },
  notice: { borderRadius: 14, padding: 14, gap: 8 },
  headerSpace: { paddingTop: 10 },
  file: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, overflow: "hidden" },
  fileOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  noPatch: { paddingHorizontal: 14, paddingBottom: 12, gap: 8 },
  line: { borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth, overflow: "hidden" },
  lastLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: 16, borderBottomRightRadius: 16, paddingBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
});
