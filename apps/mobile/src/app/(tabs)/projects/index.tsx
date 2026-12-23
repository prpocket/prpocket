import { router, useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, StyleSheet, Text, TextInput, View } from "react-native";

import { useAuth } from "../../../auth/AuthProvider";
import { Button } from "../../../Button";
import { countOf, parseProject } from "../../../inbox/board";
import { ApiError } from "../../../inbox/http";
import { prSource } from "../../../inbox/source";
import type { ProjectRef } from "../../../inbox/types";
import { PageScroll, Screen } from "../../../page";
import { useTheme } from "../../../theme";
import { Avatar, Card, Icon, SectionTitle, text } from "../../../ui";

const nameOf = (p: ProjectRef) => `${p.owner}/${p.repo}`;

/** The projects the user looks after, each with everything open in it. */
export default function ProjectsScreen() {
  const theme = useTheme();
  const { signOut } = useAuth();
  const [found, setFound] = useState<Awaited<ReturnType<typeof prSource.listProjects>> | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  const load = useCallback(async () => {
    try {
      setFound(await prSource.listProjects());
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }, [messageOf]);
  useFocusEffect(useCallback(() => void load(), [load]));

  const pull = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const add = async (project: ProjectRef | null) => {
    if (!project) return setAddError("Write it as owner/name, for example facebook/react, or paste its GitHub address.");
    setAdding(nameOf(project));
    setAddError(null);
    try {
      await prSource.addProject(project);
      setName("");
      await load();
    } catch (e) {
      setAddError(messageOf(e));
    }
    setAdding(null);
  };

  return (
    <Screen>
      <PageScroll
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pull()} tintColor={theme.accent} />}
      >
        {error && (
          <Card>
            <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
              {error}
            </Text>
            <Button kind="quiet" icon="sync" label="Try again" onPress={() => void load()} />
          </Card>
        )}
        {!found && !error && <ActivityIndicator style={styles.loading} size="large" color={theme.accent} accessibilityLabel="Loading your projects" />}

        {found?.items.length === 0 && (
          <View style={styles.empty}>
            <Text accessibilityRole="header" style={[text.strong, { color: theme.text }]}>
              Add the projects you look after
            </Text>
            <Text style={[text.body, styles.middle, { color: theme.muted }]}>See every open pull request and issue in one place, sorted by whose turn it is.</Text>
          </View>
        )}
        {found?.items.map((project) => (
          <Pressable
            key={nameOf(project)}
            accessibilityRole="button"
            accessibilityLabel={[nameOf(project), project.openPulls !== undefined && `${countOf(project.openPulls, "open pull request")}, ${countOf(project.openIssues ?? 0, "open issue")}`].filter(Boolean).join(", ")}
            onPress={() => router.push({ pathname: "/project/[owner]/[repo]", params: { owner: project.owner, repo: project.repo } })}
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

        {found?.issues && found.issues.length > 0 && (
          <>
            <SectionTitle>Issues you started on</SectionTitle>
            {found.issues.map((issue) => (
              <Pressable
                key={issue.id}
                accessibilityRole="button"
                onPress={() => router.push({ pathname: "/issue/[id]", params: { id: issue.id } })}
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
        )}

        {found && (
          <>
            <SectionTitle>Add a project</SectionTitle>
            <Card>
              <View style={styles.row}>
                <TextInput
                  accessibilityLabel="Project, as owner and name"
                  placeholder="owner/name"
                  placeholderTextColor={theme.muted}
                  value={name}
                  onChangeText={setName}
                  onSubmitEditing={() => void add(parseProject(name))}
                  editable={adding === null}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="done"
                  style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
                />
                <Button label="Add" busy={adding !== null} disabled={!name.trim()} onPress={() => void add(parseProject(name))} />
              </View>
              {addError && (
                <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
                  {addError}
                </Text>
              )}
              {found.suggestions.map((project) => (
                <Pressable
                  key={nameOf(project)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add ${nameOf(project)}`}
                  disabled={adding !== null}
                  onPress={() => void add(project)}
                  style={({ pressed }) => [styles.suggestion, { opacity: pressed || adding !== null ? 0.5 : 1 }]}
                >
                  <Avatar login={project.owner} size={22} />
                  <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.text }]}>
                    {nameOf(project)}
                  </Text>
                  <Icon name="plus-circle" size={20} color={theme.accent} />
                </Pressable>
              ))}
              <Text style={[text.small, { color: theme.muted }]}>Any public project works. Adding it changes nothing on GitHub.</Text>
            </Card>
          </>
        )}
      </PageScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, padding: 14, gap: 10, paddingBottom: 28 },
  loading: { marginTop: 60 },
  empty: { alignItems: "center", gap: 8, paddingHorizontal: 20, paddingVertical: 24 },
  middle: { textAlign: "center" },
  project: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: StyleSheet.hairlineWidth, borderRadius: 16, padding: 14 },
  counts: { flexDirection: "row", alignItems: "center", gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  grow: { flex: 1 },
  input: { flex: 1, minHeight: 50, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 0, fontSize: 16 },
  suggestion: { flexDirection: "row", alignItems: "center", gap: 10, minHeight: 44 },
});
