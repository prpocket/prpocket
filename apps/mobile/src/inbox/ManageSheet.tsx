import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, TextInput } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { openLink, SectionTitle, text, TextButton } from "../ui";
import { ApiError } from "./http";
import { LabelsSheet } from "./LabelsSheet";
import { explain, type ManageView, personQuestion, type Question, type StateChange, stateQuestion } from "./manage";
import { PeoplePicker, PersonRow } from "./PeoplePicker";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import { InOrder, withPerson } from "./soon";
import type { Label, ProjectRef } from "./types";
import { useLogin } from "./useLogin";

type List = "assignees" | "reviewers";

/** What the sheet did. */
export interface Managed {
  changed: boolean;
  /** Set when it was closed or reopened. */
  change: StateChange | null;
  /** The labels and people it should have now, to show at once. */
  shown: { labels?: Label[]; assignees?: string[] };
  /** Once GitHub has everything. False when it refused something. */
  saved: Promise<boolean>;
}

interface Props {
  item: ProjectRef & { number: number; title: string; url: string };
  /** Only for pull requests: the words to close with. Kept by the screen, so closing the sheet doesn't lose them. */
  goodbye?: { words: string; onWords: (words: string) => void };
  onClose: (managed: Managed) => void;
}

const confirm = ({ title, message, action }: Question, onYes: () => void) =>
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, onPress: onYes },
  ]);

/** Everything a maintainer sets on an issue or pull request, in one place. */
export function ManageSheet({ item, goodbye, onClose }: Props) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const me = useLogin();
  const { owner, repo, number } = item;
  const [view, setView] = useState<ManageView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<List | null>(null);
  const [labeling, setLabeling] = useState(false);
  const [changed, setChanged] = useState(false);
  const [change, setChange] = useState<StateChange | null>(null);
  const [labels, setLabels] = useState<Label[]>();
  const [savingLabels, setSavingLabels] = useState(false);
  // Labels and people show at once and are sent one after the other.
  const [queue] = useState(() => new InOrder());

  const failed = useCallback(
    (e: unknown, writing: boolean) => {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      setError(explain(e, writing));
    },
    [signOut],
  );
  const load = useCallback(
    () =>
      prSource.getManage({ owner, repo }, number).then(
        (next) => {
          setView(next);
          setError(null);
        },
        (e) => failed(e, false),
      ),
    [owner, repo, number, failed],
  );
  useEffect(() => void load(), [load]);

  const write = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      failed(e, true);
    }
    // Also after a failure, which may have changed something.
    setChanged(true);
    setBusy(false);
  };
  /** The page has shown it already. `undo` takes it back when GitHub refuses, and the message shows also when the sheet is closed. */
  const send = (problem: string, work: () => Promise<void>, undo: () => void) => {
    setChanged(true);
    queue.add(work, (e) => {
      undo();
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      Alert.alert(problem, explain(e, true), [{ text: "OK", style: "cancel" }, { text: "Open on GitHub", onPress: () => openLink(item.url) }]);
    });
  };
  const setPerson = (which: List, login: string, on: boolean) =>
    confirm(personQuestion(which, login, on, item, me), () => {
      const key = which === "assignees" ? "assignees" : "requested";
      const person = view?.[key].find((p) => p.login === login) ?? { login };
      const show = (as: boolean) => setView((now) => now && { ...now, [key]: withPerson(now[key], person, as) });
      show(on);
      setPicking(null);
      const problem = which === "assignees" ? (on ? `Could not assign ${login}` : `Could not take ${login} off`) : on ? `Could not ask ${login} to review` : "Could not take the request back";
      send(problem, async () => {
        const { people } = await prSource.setPerson(item, number, which, login, on);
        // GitHub's list, unless more is on its way.
        if (queue.waiting === 1) setView((now) => now && { ...now, [key]: people });
      }, () => show(!on));
    });
  const saveLabels = (what: { add: string[]; remove: string[] }, next: Label[]) => {
    const before = labels;
    setLabeling(false);
    setLabels(next);
    setSavingLabels(true);
    send("Could not change the labels", async () => {
      setLabels((await prSource.changeLabels({ owner, repo }, number, what)).labels);
      setSavingLabels(false);
    }, () => {
      setLabels(before);
      setSavingLabels(false);
    });
  };
  // A double tap can open the question twice, and both can be answered with yes. The message would be posted twice.
  const moving = useRef(false);
  const setState = (state: "open" | "closed") => {
    if (!view) return;
    const words = state === "closed" ? (goodbye?.words.trim() ?? "") : "";
    confirm(stateQuestion(view.kind, state, words, item), async () => {
      if (moving.current) return;
      moving.current = true;
      await write(async () => {
        await queue.done;
        const next = await prSource.setState(item, number, state, words);
        setChange(next);
        setView({ ...view, state, canClose: state === "open", canReopen: state === "closed" });
        if (next.comment === "posted") goodbye?.onWords("");
        if (next.comment === "failed") setError("It is closed, but your message may not have been posted. It is still below, so you can copy it to GitHub.");
      });
      moving.current = false;
    });
  };

  const section = (which: List, title: string, people: ManageView["assignees"], none: string) => {
    const taken = [...people.map((p) => p.login), ...(which === "reviewers" && view ? [view.author] : [])];
    const self = me !== null && !taken.some((login) => login.toLowerCase() === me.toLowerCase());
    return (
      <>
        <SectionTitle count={people.length}>{title}</SectionTitle>
        {people.length === 0 && <Text style={[text.small, { color: theme.muted }]}>{none}</Text>}
        {people.map((person) => (
          <PersonRow key={person.login} person={person} icon="x" hint={which === "assignees" ? "Takes them off" : "Takes the request back"} disabled={busy} onPress={() => setPerson(which, person.login, false)} />
        ))}
        {self && which === "assignees" && <Button kind="quiet" icon="person" label="Assign yourself" disabled={busy} onPress={() => setPerson(which, me, true)} />}
        {picking === which ? (
          <PeoplePicker
            project={item}
            first={which === "reviewers" ? (view?.suggested ?? []) : []}
            taken={taken}
            hint={which === "assignees" ? "Assigns them" : "Asks them to review"}
            disabled={busy}
            onPick={(login) => setPerson(which, login, true)}
          />
        ) : (
          <Button kind="quiet" icon="person-add" label={which === "assignees" ? "Assign someone" : "Ask someone to review"} disabled={busy} onPress={() => setPicking(which)} />
        )}
      </>
    );
  };

  const pull = view?.kind === "pull";
  const close = () => {
    if (busy) return;
    onClose({ changed, change, shown: { ...(labels ? { labels } : {}), ...(view ? { assignees: view.assignees.map((p) => p.login) } : {}) }, saved: queue.done });
  };
  // Stays there when the message could not be posted.
  const writes = goodbye && view && (view.canClose || (view.state === "closed" && change?.comment === "failed"));
  return (
    <Sheet title={`Manage #${number}`} close="Done" onClose={close}>
      <Text style={[text.small, { color: theme.muted }]}>{item.title}</Text>
      {error && (
        <>
          <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
            {error}
          </Text>
          {!view && <Button label="Try again" onPress={() => void load()} />}
          <Button kind="quiet" icon="mark-github" label="Open on GitHub" onPress={() => openLink(item.url)} />
        </>
      )}
      {!view && !error && <ActivityIndicator size="large" color={theme.accent} accessibilityLabel="Loading" />}
      {busy && <ActivityIndicator color={theme.accent} accessibilityLabel="Sending to GitHub" />}
      {view && !view.canTriage && !view.canClose && !view.canReopen && <Text style={[text.body, { color: theme.muted }]}>Only the project&apos;s team can change this.</Text>}
      {/* An older backend only knows labels. */}
      {(view?.canTriage || (!view && error)) && <Button kind="quiet" icon="tag" label={savingLabels ? "Saving the labels…" : "Labels"} disabled={busy || savingLabels} onPress={() => setLabeling(true)} />}
      {view?.canTriage && (
        <>
          {section("assignees", "Assigned", view.assignees, "Nobody is assigned.")}
          {pull && view.state === "open" && section("reviewers", "Asked to review", view.requested, "Nobody is being asked right now.")}
        </>
      )}

      {view && (writes || view.canReopen) && <SectionTitle>{view.state === "open" ? "Close without merging" : "Closed"}</SectionTitle>}
      {writes && (
        <TextInput
          accessibilityLabel="Message to the author"
          multiline
          scrollEnabled={false}
          editable={!busy}
          placeholder={`Thank ${view.author}, and say why you close it`}
          placeholderTextColor={theme.muted}
          value={goodbye.words}
          onChangeText={goodbye.onWords}
          style={[styles.input, { color: theme.text, backgroundColor: theme.card, borderColor: theme.border }]}
        />
      )}
      {writes && view.canClose && (
        <>
          <SavedReplies body={goodbye.words} onBody={goodbye.onWords} disabled={busy} />
          <TextButton icon="git-pull-request-closed" color={theme.danger} label={goodbye.words.trim() ? "Close and send the message" : "Close pull request"} disabled={busy} onPress={() => setState("closed")} />
        </>
      )}
      {view?.canReopen && <Button kind="quiet" icon="issue-reopened" label={pull ? "Reopen pull request" : "Reopen issue"} disabled={busy} onPress={() => setState("open")} />}
      {labeling && (
        <LabelsSheet
          item={item}
          onClose={() => setLabeling(false)}
          onSave={saveLabels}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 110, fontSize: 17, lineHeight: 24, textAlignVertical: "top", padding: 14, borderWidth: 1, borderRadius: 22 },
});
