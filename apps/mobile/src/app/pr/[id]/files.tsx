import { Redirect, router, Stack, useLocalSearchParams, usePreventRemove } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, type ListViewToken, Pressable, SectionList, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../../../auth/AuthProvider";
import { Button } from "../../../Button";
import { FileHeader, OPEN_LINES } from "../../../inbox/Diff";
import { DiffRow } from "../../../inbox/DiffRow";
import { Dock, DockBar } from "../../../inbox/DockBar";
import { commentOn, countComments, type DraftComment, isUnsent, NO_DRAFT, placeAgain, putComment, spotOf } from "../../../inbox/draft";
import { FilesSheet } from "../../../inbox/FilesSheet";
import { ApiError } from "../../../inbox/http";
import { LineSheet } from "../../../inbox/LineComment";
import { type DiffLine, parsePatch } from "../../../inbox/logic";
import { REVIEW_ACTION } from "../../../inbox/review";
import { ReviewSheet } from "../../../inbox/ReviewSheet";
import { prSource } from "../../../inbox/source";
import type { PrDetail, PrFiles, ReviewEvent } from "../../../inbox/types";
import { useTheme } from "../../../theme";
import { Icon, openLink, text, TextButton } from "../../../ui";

/** With more files than this, all start closed. */
const HANDFUL = 5;
type File = PrFiles["files"][number];
interface Section {
  key: string;
  file: File;
  data: DiffLine[];
}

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
  /** What was in each file the user marked as viewed, so one that changes since is new again. */
  const [viewed, setViewed] = useState<ReadonlyMap<string, string>>(new Map());
  /** The list begins at this file. A new `turn` starts it over, even at the same file. */
  const [start, setStart] = useState({ index: 0, turn: 0 });
  const [choosing, setChoosing] = useState(false);
  const [draft, setDraft] = useState(NO_DRAFT);
  /** The line whose comment is open. */
  const [spot, setSpot] = useState<DraftComment | null>(null);
  const [writing, setWriting] = useState(false);
  const [posted, setPosted] = useState<{ event: ReviewEvent; url: string } | null>(null);

  const list = useRef<SectionList<DiffLine, Section>>(null);
  const top = useRef<ListViewToken | undefined>(undefined);

  usePreventRemove(Boolean(session) && isUnsent(draft), ({ repeat }) => {
    Alert.alert("Leave without posting?", draft.comments.length > 0 ? `Your review and its ${countComments(draft.comments.length)} are not on GitHub yet.` : "Your review is not on GitHub yet.", [
      { text: "Stay", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          setDraft(NO_DRAFT);
          repeat();
        },
      },
    ]);
  });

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
          setStart((now) => ({ index: 0, turn: now.turn + 1 }));
          setDraft((now) => ({ ...now, comments: placeAgain(now.comments, next.files) }));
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

  const reviewing = pr?.role === "reviewer";
  /** 0 when comments on lines can't be written here. */
  const maxComments = reviewing && !posted ? (files?.lineComments ?? 0) : 0;
  const { comments } = draft;
  const written = useMemo(() => new Map(comments.map((c) => [spotOf(c), c])), [comments]);
  const perFile = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { path, lost } of comments) if (!lost) counts.set(path, (counts.get(path) ?? 0) + 1);
    return counts;
  }, [comments]);
  const sections = useMemo(
    () => (files?.files ?? []).slice(start.index).map((file): Section => ({ key: file.path, file, data: open.get(file.path) ?? [] })),
    [files, open, start.index],
  );

  const pressLine = useCallback(
    (path: string, line: DiffLine) => {
      const empty = commentOn(path, line);
      if (!empty) return;
      const existing = written.get(spotOf(empty));
      if (existing || comments.length < maxComments) setSpot(existing ?? empty);
      else Alert.alert("That is a lot of comments", `A review can have up to ${maxComments} comments on lines. Post this review, then start another one.`);
    },
    [written, comments.length, maxComments],
  );
  const renderLine = useCallback(
    ({ item, index, section }: { item: DiffLine; index: number; section: Section }) => {
      const { path } = section.file;
      const here = commentOn(path, item);
      return (
        <DiffRow
          path={path}
          line={item}
          last={index === section.data.length - 1}
          comment={here ? written.get(spotOf(here))?.body : undefined}
          onPress={maxComments > 0 ? pressLine : undefined}
        />
      );
    },
    [written, maxComments, pressLine],
  );
  const noteTop = useCallback(({ viewableItems }: { viewableItems: ListViewToken[] }) => {
    top.current = viewableItems[0];
  }, []);

  const openFile = ({ path, patch }: File) => setOpen((now) => (!patch || now.has(path) ? now : new Map(now).set(path, parsePatch(patch))));
  const closeFile = (path: string) => {
    // In the middle of the file, its lines above the screen go too. Its start is the place to be then.
    const first = top.current;
    if ((first?.section as Section | undefined)?.key === path && first?.index != null) {
      const sectionIndex = sections.findIndex((s) => s.key === path);
      if (sectionIndex >= 0) list.current?.scrollToLocation({ sectionIndex, itemIndex: 0, animated: false });
    }
    setOpen((now) => {
      const next = new Map(now);
      next.delete(path);
      return next;
    });
  };
  const contentOf = (file: File) => file.patch ?? files?.headSha ?? "";
  const isViewed = (file: File) => viewed.get(file.path) === contentOf(file);
  const toggleViewed = (file: File) => {
    const next = new Map(viewed);
    if (isViewed(file)) next.delete(file.path);
    else {
      next.set(file.path, contentOf(file));
      closeFile(file.path);
    }
    setViewed(next);
  };
  const startAt = (index: number) => setStart((now) => ({ index, turn: now.turn + 1 }));

  // This page isn't behind the guard in _layout.tsx.
  if (!session) return <Redirect href="/sign-in" />;

  const total = (key: "additions" | "deletions") => files?.files.reduce((sum, f) => sum + f[key], 0) ?? 0;
  const before = files?.files[start.index - 1];

  return (
    <View style={[styles.screen, { backgroundColor: theme.background }]}>
      <Stack.Screen
        options={{
          title: pr ? `Changes in #${pr.number}` : "Changes",
          headerRight:
            files && files.files.length > 1
              ? () => (
                  <Pressable accessibilityRole="button" accessibilityLabel="Go to a file" hitSlop={12} onPress={() => setChoosing(true)} style={styles.headerIcon}>
                    <Icon name="list-unordered" size={22} color={theme.accent} />
                  </Pressable>
                )
              : undefined,
        }}
      />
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
          key={start.turn}
          ref={list}
          sections={sections}
          onViewableItemsChanged={noteTop}
          // Only files the user already reached are scrolled to, and those are measured.
          onScrollToIndexFailed={() => undefined}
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
              {maxComments > 0 && start.index === 0 && <Text style={[text.small, { color: theme.muted }]}>Tap a line to comment on it.</Text>}
              {before && (
                <View style={styles.before}>
                  <TextButton
                    icon="arrow-up"
                    label={`Back to ${before.path.split("/").pop()}`}
                    onPress={() => {
                      openFile(before);
                      startAt(start.index - 1);
                    }}
                  />
                  <TextButton label="Show from the first file" onPress={() => startAt(0)} />
                </View>
              )}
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
            const seen = isViewed(file);
            const waiting = perFile.get(path) ?? 0;
            return (
              // The background hides the lines that scroll behind the rounded corners.
              <View style={[styles.headerSpace, { backgroundColor: theme.background }]}>
                <View style={[styles.file, data.length > 0 && styles.fileOpen, { backgroundColor: theme.card, borderColor: theme.border }]}>
                  <View style={styles.headerRow}>
                    <View style={styles.grow}>
                      <FileHeader file={file} open={data.length > 0} onToggle={patch ? () => (data.length > 0 ? closeFile(path) : openFile(file)) : undefined} />
                    </View>
                    <Pressable
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: seen }}
                      accessibilityLabel={`Viewed ${path}`}
                      onPress={() => toggleViewed(file)}
                      style={({ pressed }) => [styles.viewed, { opacity: pressed ? 0.5 : 1 }]}
                    >
                      <Icon name={seen ? "check-circle-fill" : "circle"} size={18} color={seen ? theme.success : theme.muted} />
                      <Text style={[styles.viewedLabel, { color: theme.muted }]}>Viewed</Text>
                    </Pressable>
                  </View>
                  {waiting > 0 && data.length === 0 && (
                    <Text style={[text.small, styles.waiting, { color: theme.accent }]}>{countComments(waiting)} not posted yet</Text>
                  )}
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
          renderItem={renderLine}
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
        <DockBar
          solid
          icon="code-review"
          label={comments.length > 0 ? `Finish your review (${comments.length})` : "Write your review"}
          hint={comments.length > 0 ? `${countComments(comments.length)} on lines, not posted yet` : "Approve, request changes or comment"}
          onPress={() => setWriting(true)}
        />
      ) : files && prError && !pr ? (
        <Dock>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {prError}
          </Text>
          <TextButton label="Try again" icon="sync" onPress={() => void loadPr()} />
        </Dock>
      ) : null}
      {choosing && files && (
        <FilesSheet
          files={files.files}
          isViewed={isViewed}
          comments={perFile}
          onClose={() => setChoosing(false)}
          onPick={(index) => {
            openFile(files.files[index]);
            startAt(index);
            setChoosing(false);
          }}
        />
      )}
      {spot && (
        <LineSheet
          comment={spot}
          onClose={(body) => {
            setDraft((now) => ({ ...now, comments: putComment(now.comments, { ...spot, body }) }));
            setSpot(null);
          }}
        />
      )}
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
  headerIcon: { paddingHorizontal: 8 },
  before: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 12 },
  headerRow: { flexDirection: "row", alignItems: "center" },
  viewed: { alignItems: "center", justifyContent: "center", gap: 2, minWidth: 56, minHeight: 52, paddingRight: 6 },
  viewedLabel: { fontSize: 11 },
  waiting: { paddingHorizontal: 14, paddingBottom: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
});
