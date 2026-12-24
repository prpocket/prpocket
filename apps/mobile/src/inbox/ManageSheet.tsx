import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Share, StyleSheet, Text, TextInput } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { Button } from "../Button";
import { useTheme } from "../theme";
import { Card, openLink, SectionTitle, text, TextButton } from "../ui";
import { setGone } from "./gone";
import { ApiError } from "./http";
import { itemKey } from "./known";
import { LabelsSheet } from "./LabelsSheet";
import { draftQuestion, type ItemText, lockQuestion, wholeText } from "./edit";
import { readManage } from "./useManageAhead";
import { knownNow } from "./remember";
import { explain, lacksAccess, manageKey, type ManageView, type Milestone, personQuestion, type Question, type StateChange, stateQuestion } from "./manage";
import { OptionRow, Options } from "./OptionRow";
import { PeoplePicker, PersonRow } from "./PeoplePicker";
import { SavedReplies } from "./SavedReplies";
import { Sheet } from "./Sheet";
import { prSource } from "./source";
import { InOrder, withPerson } from "./soon";
import { TextSheet } from "./TextSheet";
import { INSTALL_URL, useInstalled } from "./useInstalled";
import type { Label, ProjectRef, SetupReport } from "./types";
import { useLogin } from "./useLogin";

type List = "assignees" | "reviewers";

/** What the sheet did. */
export interface Managed {
  changed: boolean;
  /** Set when it was closed or reopened. */
  change: StateChange | null;
  /** The labels and people it should have now, to show at once. */
  shown: { labels?: Label[]; assignees?: string[]; draft?: boolean } & Partial<ItemText>;
  /** Once GitHub has everything. False when it refused something. */
  saved: Promise<boolean>;
}

interface Props {
  item: ProjectRef & { number: number; title: string; body?: string; url: string; home?: ProjectRef; setup?: SetupReport };
  /** Only for pull requests: the words to close with. Kept by the screen, so closing the sheet doesn't lose them. */
  goodbye?: { words: string; onWords: (words: string) => void };
  onClose: (managed: Managed) => void;
}

/** The account has PRPocket, but mostly not for this repository. */
const noAccess = (e: unknown, installed: boolean | null): boolean => installed === true && e instanceof ApiError && e.code === "setup_incomplete";

const confirm = ({ title, message, action }: Question, onYes: () => void) =>
  Alert.alert(title, message, [
    { text: "Cancel", style: "cancel" },
    { text: action, onPress: onYes },
  ]);

/** Everything the user may do to an issue or pull request besides reading and reviewing it, in one place. */
export function ManageSheet({ item, goodbye, onClose }: Props) {
  const theme = useTheme();
  const { signOut } = useAuth();
  const me = useLogin();
  const { owner, repo, number } = item;
  const [known] = useState(knownNow);
  const key = manageKey(item);
  // What was read ahead shows until the newest is here.
  const [view, setView] = useState<ManageView | null>(() => known.managed.get(key)?.value ?? null);
  const wrote = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState<List | null>(null);
  const [labeling, setLabeling] = useState(false);
  const [changed, setChanged] = useState(false);
  const [change, setChange] = useState<StateChange | null>(null);
  const [labels, setLabels] = useState<Label[]>();
  const [savingLabels, setSavingLabels] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saved, setSaved] = useState<ItemText | null>(null);
  const [start, setStart] = useState<ItemText | null>(null);
  /** The project's milestones, while the user is choosing one. */
  const [milestones, setMilestones] = useState<Milestone[] | null>(null);
  // GitHub refuses every change from here where PRPocket isn't installed, so those lead to its own page.
  const installed = useInstalled(owner, true);
  const outside = installed === false;
  // Until the user has been to GitHub to give it. If they didn't, GitHub's refusal says so.
  const [asked, setAsked] = useState(false);
  const noAccessYet = !outside && !asked && lacksAccess(item);
  const onGitHub = () => openLink(item.url);
  // Labels and people show at once and are sent one after the other.
  const [queue] = useState(() => new InOrder());

  const failed = useCallback(
    (e: unknown, writing: boolean) => {
      if (e instanceof ApiError && e.code === "unauthenticated") void signOut();
      const said = explain(e, writing);
      setError(said);
      // The message is on top of the page, and most buttons are far below it.
      if (writing) {
        Alert.alert("That didn't work", said, [{ text: "OK", style: "cancel" }, noAccess(e, installed) ? { text: "Choose repositories", onPress: () => openLink(INSTALL_URL) } : { text: "Open on GitHub", onPress: () => openLink(item.url) }]);
      }
    },
    [signOut, installed, item.url],
  );
  const load = useCallback(() => {
    // An answer from before the user changed something must not hide the change.
    const changes = () => queue.added + wrote.current;
    const before = changes();
    return readManage(known, { owner, repo, number }).then(
      (next) => {
        if (changes() !== before) return;
        setView(next);
        setError(null);
      },
      (e) => changes() === before && failed(e, false),
    );
  }, [known, queue, owner, repo, number, failed]);
  useEffect(() => void load(), [load]);
  // The next time it is opened it starts from here.
  useEffect(() => {
    if (view) known.managed.set(key, view, Date.now());
  }, [known, key, view]);

  const write = async (work: () => Promise<void>) => {
    wrote.current++;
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
      Alert.alert(problem, explain(e, true), [{ text: "OK", style: "cancel" }, noAccess(e, installed) ? { text: "Choose repositories", onPress: () => openLink(INSTALL_URL) } : { text: "Open on GitHub", onPress: () => openLink(item.url) }]);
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
    confirm(stateQuestion(view.kind, state, words, item, own), async () => {
      if (moving.current) return;
      moving.current = true;
      await write(async () => {
        await queue.done;
        const next = await prSource.setState(item, number, state, words);
        setChange(next);
        setGone(itemKey(item, number), state === "closed");
        setView((now) => now && { ...now, state, canClose: state === "open", canReopen: state === "closed" });
        // What else is possible again, only GitHub knows.
        if (state === "open") void load();
        if (next.comment === "posted") goodbye?.onWords("");
        if (next.comment === "failed") setError("It is closed, but your message may not have been posted. It is still below, so you can copy it to GitHub.");
      });
      moving.current = false;
    });
  };

  const setDraft = (draft: boolean) =>
    confirm(draftQuestion(draft, item), () => {
      const show = (as: boolean) => setView((now) => now && { ...now, draft: as });
      show(draft);
      send(draft ? "It could not be made a draft" : "It could not be marked as ready", () => prSource.setDraft(item, number, draft), () => show(!draft));
    });
  const setLocked = (locked: boolean) =>
    confirm(lockQuestion(locked, item), () => {
      const show = (as: boolean) => setView((now) => now && { ...now, locked: as });
      show(locked);
      send(locked ? "It could not be locked" : "It could not be unlocked", () => prSource.setLocked(item, number, locked), () => show(!locked));
    });
  const edit = () => {
    setStart(saved ?? wholeText(item));
    setEditing(true);
  };
  const chooseMilestone = async () => {
    if (milestones) return setMilestones(null);
    setBusy(true);
    try {
      setMilestones(await prSource.getMilestones(item, number));
      setError(null);
    } catch (e) {
      failed(e, false);
    }
    setBusy(false);
  };
  const setMilestone = (wanted: Milestone | null) =>
    write(async () => {
      const milestone = (await prSource.setMilestone(item, number, wanted?.number ?? null)) ?? undefined;
      setView((now) => now && { ...now, milestone });
      setMilestones(null);
    });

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
  const own = view !== null && me?.toLowerCase() === view.author.toLowerCase();
  const close = () => {
    if (busy) return;
    onClose({ changed, change, shown: { ...(labels ? { labels } : {}), ...(view ? { assignees: view.assignees.map((p) => p.login) } : {}), ...(view?.draft === undefined ? {} : { draft: view.draft }), ...saved }, saved: queue.done });
  };
  // Stays there when the message could not be posted.
  const writes = goodbye && view && !outside && (view.canClose || (view.state === "closed" && change?.comment === "failed"));
  return (
    <Sheet title={`Manage #${number}`} close="Done" onClose={close}>
      <Text style={[text.small, { color: theme.muted }]}>{saved?.title ?? item.title}</Text>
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
      {noAccessYet && (
        <Card>
          <Text style={[text.strong, { color: theme.text }]}>Give PRPocket access first</Text>
          <Text style={[text.small, { color: theme.muted }]}>
            GitHub refuses changes from here, because {repo} is not among the repositories you chose for PRPocket.
          </Text>
          <Button
            icon="link-external"
            label="Choose repositories"
            onPress={() => {
              openLink(INSTALL_URL);
              setAsked(true);
            }}
          />
        </Card>
      )}
      {outside && view && (
        <Text style={[text.small, { color: theme.muted }]}>
          {owner} hasn&apos;t added PRPocket, so GitHub lets you change these only on its own page.
        </Text>
      )}
      <Options>
        {view?.canEdit && <OptionRow icon="pencil" label="Edit title and description" outside={outside} disabled={busy} onPress={outside ? onGitHub : edit} />}
        {view?.canDraft && view.state === "open" && (
          <OptionRow
            icon={view.draft ? "git-pull-request" : "git-pull-request-draft"}
            label={view.draft ? "Ready for review" : "Turn into a draft"}
            outside={outside}
            disabled={busy}
            onPress={outside ? onGitHub : () => setDraft(!view.draft)}
          />
        )}
        {/* An older backend only knows labels. */}
        {(view?.canTriage || (!view && error)) && <OptionRow icon="tag" label="Labels" outside={outside} busy={savingLabels} disabled={busy} onPress={outside ? onGitHub : () => setLabeling(true)} />}
        {view?.canTriage && view.canLock !== undefined && (
          <OptionRow icon="milestone" label="Milestone" value={view.milestone?.title ?? "None"} outside={outside} disabled={busy} onPress={outside ? onGitHub : () => void chooseMilestone()} />
        )}
        {view?.canLock && <OptionRow icon={view.locked ? "unlock" : "lock"} label={view.locked ? "Unlock the conversation" : "Lock the conversation"} outside={outside} disabled={busy} onPress={outside ? onGitHub : () => setLocked(!view.locked)} />}
        {outside && (view?.canClose || view?.canReopen) && (
          <OptionRow danger={view.canClose} icon={view.canClose ? "git-pull-request-closed" : "issue-reopened"} label={view.canClose ? "Close" : "Reopen"} outside onPress={onGitHub} />
        )}
        <OptionRow icon="share" label="Share the link" onPress={() => void Share.share({ message: item.url }).catch(() => undefined)} />
      </Options>
      {milestones && (
        <>
          <SectionTitle>Milestone</SectionTitle>
          {milestones.length === 0 && <Text style={[text.small, { color: theme.muted }]}>The project has no open milestones.</Text>}
          <Options>
            {milestones.map((one) => (
              <OptionRow key={one.number} icon={one.number === view?.milestone?.number ? "check-circle-fill" : "circle"} label={one.title} disabled={busy} onPress={() => void setMilestone(one)} />
            ))}
            {view?.milestone && <OptionRow icon="x" label="No milestone" disabled={busy} onPress={() => void setMilestone(null)} />}
          </Options>
        </>
      )}
      {view?.canTriage && !outside && (
        <>
          {section("assignees", "Assigned", view.assignees, "Nobody is assigned.")}
          {pull && view.state === "open" && section("reviewers", "Asked to review", view.requested, "Nobody is being asked right now.")}
        </>
      )}

      {view && !outside && (writes || view.canReopen) && <SectionTitle>{view.state === "open" ? "Close without merging" : "Closed"}</SectionTitle>}
      {writes && (
        <TextInput
          accessibilityLabel="Message to close it with"
          multiline
          scrollEnabled={false}
          editable={!busy}
          placeholder={own ? "Say why you close it, if you like" : `Thank ${view.author}, and say why you close it`}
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
      {view?.canReopen && !outside && <Button kind="quiet" icon="issue-reopened" label={pull ? "Reopen pull request" : "Reopen issue"} disabled={busy} onPress={() => setState("open")} />}
      {editing && (
        <TextSheet
          item={item}
          start={start}
          onClose={() => setEditing(false)}
          onSaved={(now) => {
            setEditing(false);
            setSaved(now);
            setChanged(true);
          }}
        />
      )}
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
