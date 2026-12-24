import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import { Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";

import { go } from "../../../go";
import { useAuth } from "../../../auth/AuthProvider";
import { Button } from "../../../Button";
import { byAge } from "../../../inbox/assigned";
import { AssignedCard } from "../../../inbox/AssignedCard";
import { countOf, parseItem, parseProject } from "../../../inbox/board";
import { ApiError } from "../../../inbox/http";
import { setGone, useGone } from "../../../inbox/gone";
import { boardKey, isFresh, pendingId, toOffer } from "../../../inbox/known";
import { LoadNote } from "../../../inbox/LoadNote";
import { keep, knownNow } from "../../../inbox/remember";
import { Skeleton } from "../../../inbox/Skeleton";
import { prSource } from "../../../inbox/source";
import type { ProjectRef } from "../../../inbox/types";
import { useAssigned } from "../../../inbox/useAssigned";
import { useSharedInbox } from "../../../inbox/useInbox";
import { useMode } from "../../../mode";
import { byWaiting } from "../../../modes";
import { PageScroll, Screen } from "../../../page";
import { useTheme } from "../../../theme";
import { Avatar, Card, Icon, SectionTitle, text } from "../../../ui";

/** `at`: when it was read. */
type Found = Awaited<ReturnType<typeof prSource.listProjects>> & { at: number };

const nameOf = (p: ProjectRef) => `${p.owner}/${p.repo}`;

/** The user's projects, each with everything open in it. What the mode is about comes first. */
export default function ProjectsScreen() {
  const theme = useTheme();
  const contributing = useMode() === "contributing";
  const assigned = useAssigned(contributing);
  const { author, reviewer } = useSharedInbox().lists;
  const reviews = reviewer.items;
  const { signOut } = useAuth();
  const [known] = useState(knownNow);
  // Starts with the copy on the phone.
  const [read, setFound] = useState<Found | null>(() => (known.saved.projects ? { suggestions: [], ...known.saved.projects } : null));
  // A project that was removed, or an issue the user stopped working on, leaves at once.
  const gone = useGone();
  const found = useMemo(() => read && { ...read, items: read.items.filter((p) => !gone.has(boardKey(p))), issues: read.issues?.filter((issue) => !gone.has(issue.id)) }, [read, gone]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);
  const [name, setName] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [addError, setAddError] = useState<string | null>(null);

  const messageOf = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      return e instanceof Error ? e.message : "Something went wrong.";
    },
    [signOut],
  );
  // Only the newest load may change the list, so an answer from before a project was added never hides it.
  const turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    setLoading(true);
    const at = Date.now();
    try {
      const { items, suggestions, issues = [] } = await prSource.listProjects();
      if (mine !== turn.current) return;
      setFound({ items, suggestions, issues, at });
      for (const issue of issues) known.glimpses.set(issue.id, issue, at);
      // Added or started on again.
      if (at > known.wroteAt) for (const key of [...items.map(boardKey), ...issues.map((issue) => issue.id)]) setGone(key, false);
      keep(known, { projects: { items, issues, suggestions, at } });
      setError(null);
    } catch (e) {
      if (mine !== turn.current) return;
      setError(messageOf(e));
    }
    setNow(Date.now());
    setLoading(false);
  }, [known, messageOf]);
  useFocusEffect(
    useCallback(() => {
      if (!isFresh(known.saved.projects?.at, known.wroteAt, Date.now())) void load();
    }, [known, load]),
  );

  const pull = async () => {
    setRefreshing(true);
    await Promise.all([load(), contributing && assigned.load()]);
    setRefreshing(false);
  };

  const item = parseItem(name);
  /** A link to one pull request or issue also opens it. */
  const add = async (project: ProjectRef | null, open: ReturnType<typeof parseItem> = null) => {
    if (!project) return setAddError("Write it as owner/name, for example facebook/react, or paste its GitHub address.");
    setAdding(nameOf(project));
    setAddError(null);
    try {
      const isNew = !found?.items.some((p) => boardKey(p) === boardKey(project));
      if (isNew) {
        await prSource.addProject(project);
        setGone(boardKey(project), false);
      }
      setName("");
      if (open) {
        const params = { id: pendingId(project, open.number) };
        go(open.kind === "pull" ? { pathname: "/pr/[id]", params } : { pathname: "/issue/[id]", params });
      }
      if (isNew) await load();
    } catch (e) {
      setAddError(messageOf(e));
    }
    setAdding(null);
  };

  const offers = found ? toOffer(contributing ? (author.items ?? []) : [], found.suggestions, found.items) : [];
  // Old work that nobody touches is no reason to push the projects down.
  const onlyOld = assigned.found !== null && assigned.found.items.length > 0 && assigned.found.problems.length === 0 && byAge(assigned.found.items, assigned.now).recent.length === 0;
  const projects = contributing ? found?.items.map((project) => ({ project, waiting: 0 })) : byWaiting(found?.items ?? [], reviews ?? []);
  const started = found?.issues && found.issues.length > 0 && (
    <>
      <SectionTitle>Issues you started on</SectionTitle>
      {found.issues.map((issue) => (
        <Pressable
          key={issue.id}
          accessibilityRole="button"
          onPress={() => go({ pathname: "/issue/[id]", params: { id: issue.id } })}
          style={({ pressed }) => [styles.project, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
        >
          <Icon name="issue-opened" size={20} color={theme.accent} />
          <View style={styles.grow}>
            <Text numberOfLines={2} style={[text.strong, { color: theme.text }]}>
              {issue.title}
            </Text>
            <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
              {issue.repo} {issue.ticket ?? `#${issue.number}`}
            </Text>
          </View>
          <Icon name="chevron-right" color={theme.muted} />
        </Pressable>
      ))}
    </>
  );

  return (
    <Screen>
      <PageScroll
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pull()} tintColor={theme.accent} />}
      >
        <LoadNote problem={error} loading={loading && !refreshing} at={found?.at} now={now} onRetry={() => void load()} />
        {contributing && !onlyOld && <AssignedCard assigned={assigned} />}
        {!found && !error && <Skeleton label="Loading your projects" />}

        {found?.items.length === 0 && (
          <View style={styles.empty}>
            <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
              Add your first project
            </Text>
            <Text style={[text.body, styles.middle, { color: theme.muted }]}>
              {contributing ? "See which of its issues are free to take, and pick one to work on." : "See every open pull request sorted by whose turn it is, and the issues nobody has answered yet."}
            </Text>
          </View>
        )}
        {contributing && started}
        {contributing && started && projects && projects.length > 0 && <SectionTitle>Your projects</SectionTitle>}
        {projects?.map(({ project, waiting }) => (
          <Pressable
            key={nameOf(project)}
            accessibilityRole="button"
            accessibilityLabel={[nameOf(project), project.openPulls !== undefined && `${countOf(project.openPulls, "open pull request")}, ${countOf(project.openIssues ?? 0, "open issue")}`, waiting > 0 && `${waiting} waiting for your review`].filter(Boolean).join(", ")}
            onPress={() => go({ pathname: "/project/[owner]/[repo]", params: { owner: project.owner, repo: project.repo } })}
            style={({ pressed }) => [styles.project, { backgroundColor: pressed ? theme.raised : theme.card, borderColor: theme.border }]}
          >
            <Avatar login={project.owner} size={36} />
            <View style={styles.grow}>
              <Text numberOfLines={1} style={[text.strong, { color: theme.text }]}>
                {project.repo}
              </Text>
              <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
                {project.owner}
              </Text>
              {waiting > 0 && <Text style={[text.small, styles.waiting, { color: theme.accent }]}>{waiting} waiting for your review</Text>}
            </View>
            {project.openPulls !== undefined && (
              <View style={styles.counts}>
                <Icon name="git-pull-request" size={14} color={theme.muted} />
                <Text style={[text.small, { color: theme.text }]}>{project.openPulls}</Text>
                <Icon name="issue-opened" size={14} color={theme.muted} />
                <Text style={[text.small, { color: theme.text }]}>{project.openIssues}</Text>
              </View>
            )}
            <Icon name="chevron-right" color={theme.muted} />
          </Pressable>
        ))}

        {!contributing && started}

        {found && (
          <>
            {found.items.length > 0 && <SectionTitle>Add a project</SectionTitle>}
            <Card>
              <View style={styles.row}>
                <TextInput
                  accessibilityLabel="Project, as owner and name, or a GitHub link"
                  placeholder="owner/name or a GitHub link"
                  placeholderTextColor={theme.muted}
                  value={name}
                  onChangeText={setName}
                  onSubmitEditing={() => void add(parseProject(name), item)}
                  editable={adding === null}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                  style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
                />
                <Button label={item ? "Open" : "Add"} busy={adding !== null} disabled={!name.trim()} onPress={() => void add(parseProject(name), item)} />
              </View>
              {addError && (
                <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
                  {addError}
                </Text>
              )}
              {offers.map(({ project, contributes }) => (
                <Pressable
                  key={nameOf(project)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${nameOf(project)}${contributes ? ", you have an open pull request there" : ""}`}
                  disabled={adding !== null}
                  onPress={() => void add(project)}
                  style={({ pressed }) => [styles.suggestion, { opacity: pressed || adding !== null ? 0.5 : 1 }]}
                >
                  <Avatar login={project.owner} size={22} />
                  <View style={styles.grow}>
                    <Text numberOfLines={1} style={[text.small, { color: theme.text }]}>
                      {nameOf(project)}
                    </Text>
                    {contributes && <Text style={[text.small, { color: theme.muted }]}>You have an open pull request here</Text>}
                  </View>
                  <Icon name="plus-circle" size={20} color={theme.accent} />
                </Pressable>
              ))}
              <Text style={[text.small, { color: theme.muted }]}>Any public project works. A link to a pull request or issue adds its project and opens it here. Nothing on GitHub changes.</Text>
            </Card>
          </>
        )}
        {contributing && onlyOld && <AssignedCard assigned={assigned} />}
      </PageScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: 14, gap: 10, paddingBottom: 28 },
  empty: { alignItems: "center", gap: 8, paddingHorizontal: 20, paddingVertical: 24 },
  middle: { textAlign: "center" },
  project: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 24, padding: 14 },
  waiting: { fontWeight: "600" },
  counts: { flexDirection: "row", alignItems: "center", gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  input: { flex: 1, minHeight: 50, borderWidth: 1, borderRadius: 25, paddingHorizontal: 14, paddingVertical: 0, fontSize: 16 },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
});
