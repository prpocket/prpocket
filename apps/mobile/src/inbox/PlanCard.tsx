import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { AgentMark } from "../AgentMark";
import { type Agent, agentOf, setupFor } from "../agents";
import { useAgent } from "../agent";
import { Button } from "../Button";
import { go } from "../go";
import { useTheme } from "../theme";
import { Card, Icon, openLink, text, TextButton } from "../ui";
import { pickModel, workLabel } from "./auto";
import { buildInstruction } from "./logic";
import { splitPlan } from "./later";
import { LaterSheet } from "./LaterSheet";
import { useModel } from "./ModelChoice";
import { EDIT_REQUEST, type NextStep, nextStep } from "./next";
import { hasAgent, inShort, planOf } from "./plan";
import { knownNow } from "./remember";
import type { PrDetail, PrSummary } from "./types";
import { bringBack, notNow, tidy, useLater } from "./useLater";
import { useSend } from "./useSend";
import { readPull } from "./useWork";

/** Reading each one costs requests to GitHub. */
const LOOK_AT = 3;
const THEN = 2;

interface Found {
  pr: PrDetail;
  step: NextStep;
}

/**
 * The first pull request with something to do now. What the list says can turn out to be a wait.
 * The others are read too, after it: they are what the user opens next, and then show at once.
 */
function useFirst(wanted: PrSummary[], agent: Agent) {
  const [known] = useState(knownNow);
  const [found, setFound] = useState<{ of: PrSummary[]; first: Found | null } | null>(null);
  useEffect(() => {
    let stopped = false;
    void (async () => {
      let first: Found | null = null;
      for (const { id, updatedAt } of wanted.slice(0, LOOK_AT)) {
        const read = await readPull(known, id, updatedAt).catch(() => null);
        const pr = read && { ...read, setup: setupFor(read.setup, agent.id) };
        if (stopped) return;
        if (first) continue;
        const step = pr && nextStep(pr, pr.latestRun ?? null, known.checkups.get(id)?.value ?? null, Date.now(), agent);
        if (!pr || step?.tone !== "act") continue;
        first = { pr, step };
        setFound({ of: wanted, first });
      }
      if (!first) setFound({ of: wanted, first });
    })();
    return () => {
      stopped = true;
    };
  }, [known, wanted, agent]);
  // The last answer stays while the list is read again, unless its pull request is off the plan.
  const still = found?.first && wanted.some((pr) => pr.id === found.first!.pr.id) ? found.first : null;
  return { first: still, looking: found?.of !== wanted };
}

const open = (id: string) => go({ pathname: "/pr/[id]", params: { id } });
const openRun = (id: string) => go({ pathname: "/run/[id]", params: { id } });

/** What to start with today, and one button that does it. */
export function PlanCard({ items, now, onEdit, onStarted }: { items: PrSummary[]; now: number; onEdit: (pr: PrDetail, step: NextStep) => void; onStarted: () => void }) {
  const agent = useAgent();
  const { name: ai, limits } = agent;
  const theme = useTheme();
  const later = useLater();
  const { wanted, off } = useMemo(() => splitPlan(planOf(items), later), [items, later]);
  // Also as time passes, which is when `now` changes.
  useEffect(() => tidy(items, now), [items, now]);
  const [choosing, setChoosing] = useState<PrSummary | null>(null);
  const { first, looking } = useFirst(wanted, agent);
  const [pick] = useModel();
  const { busy, error, send, forgetError } = useSend();
  const working = items.filter(hasAgent);

  // Until it is read, the list says roughly what it needs.
  const pr = first?.pr ?? (looking ? wanted[0] : undefined);
  const then = wanted.filter((one) => one.id !== pr?.id).slice(0, THEN);
  const listed = items.find((one) => one.id === pr?.id);
  const action = first?.step.action;
  const starts = action?.kind === "ask" && action.label !== EDIT_REQUEST;

  const act = async () => {
    if (!first || !action) return;
    if (action.kind === "run") return openRun(action.runId);
    if (action.kind === "url") return openLink(action.url);
    if (action.kind === "setup") return go({ pathname: "/setup/[id]", params: { id: first.pr.id } });
    if (action.kind !== "ask") return open(first.pr.id);
    if (!starts) return onEdit(first.pr, first.step);
    const { words, attachments } = action;
    const model = pick !== "automatic" ? pick : first.pr.setup.outdated ? undefined : pickModel(words, "change", attachments);
    const run = await send(first.pr.id, buildInstruction(words, attachments), { mode: "change", ...(model ? { model } : {}), includeFailures: attachments.some((a) => a.id === "checks") });
    if (run) onStarted();
  };

  return (
    <Card>
      {pr ? (
        <>
          <Pressable accessibilityRole="button" accessibilityLabel={`Start with ${workLabel(pr)}, ${pr.title}. ${first?.step.title ?? inShort(pr as PrSummary)}`} onPress={() => open(pr.id)} style={styles.words}>
            <View style={styles.row}>
              <Text numberOfLines={1} style={[text.small, styles.grow, { color: theme.accent, fontWeight: "700" }]}>
                Start with {workLabel(pr)}
              </Text>
              <Icon name="chevron-right" color={theme.muted} />
            </View>
            <Text style={[styles.title, { color: theme.text }]}>{first?.step.title ?? inShort(pr as PrSummary)}</Text>
            <Text numberOfLines={1} style={[text.small, { color: theme.muted }]}>
              {pr.title}
            </Text>
            {first && <Text style={[text.small, { color: theme.text }]}>{first.step.why}</Text>}
          </Pressable>
          {error && (
            <Text accessibilityRole="alert" style={[text.small, { color: theme.danger }]}>
              {error}
            </Text>
          )}
          {!first ? (
            <View style={styles.row}>
              <ActivityIndicator size="small" color={theme.accent} />
              <Text style={[text.small, { color: theme.muted }]}>Looking at what it needs…</Text>
            </View>
          ) : starts ? (
            <>
              <Button icon="sparkle-fill" label={`Let ${ai} do it`} busy={busy} onPress={() => void act()} />
              <View style={[styles.row, styles.under]}>
                <Text style={[text.small, styles.grow, { color: theme.muted }]}>Uses your {limits}. You read it before anything is pushed.</Text>
                <TextButton label="Edit first" color={theme.agent} disabled={busy} onPress={() => onEdit(first.pr, first.step)} />
              </View>
            </>
          ) : (
            <Button agent={action?.kind === "setup" || action?.kind === "ask"} label={action && action.kind !== "tab" && action.kind !== "rerun" ? action.label : "Open it"} onPress={() => (action ? void act() : open(first.pr.id))} />
          )}
        </>
      ) : (
        <View style={styles.row}>
          <Icon name="check-circle-fill" size={20} color={theme.success} />
          <View style={styles.grow}>
            <Text style={[text.strong, { color: theme.text }]}>{off.length > 0 ? "Nothing else for now" : "Nothing needs you now"}</Text>
            <Text style={[text.small, { color: theme.muted }]}>{off.length > 0 ? "What you put off comes back by itself." : wanted.length > 0 ? "What is left waits for the checks or for other people." : "Your open pull requests wait on others."}</Text>
          </View>
        </View>
      )}
      {(listed || off.length > 0) && (
        <View style={[styles.row, styles.later]}>
          <View style={styles.grow}>
            {off.length > 0 && <Quiet label={`${off.length} put off. Show`} says={`${off.length} put off. Suggest ${off.length === 1 ? "it" : "them"} again`} onPress={bringBack} />}
          </View>
          {listed && <Quiet label="Not now" says={`Not now. Suggest ${workLabel(listed)} later`} disabled={busy} onPress={() => setChoosing(listed)} />}
        </View>
      )}
      {choosing && (
        <LaterSheet
          name={workLabel(choosing)}
          onClose={() => setChoosing(null)}
          onPick={(until) => {
            notNow(choosing, until);
            forgetError();
            setChoosing(null);
          }}
        />
      )}
      {(working.length > 0 || (pr && then.length > 0)) && (
        <View style={[styles.rest, { borderColor: theme.border }]}>
          {working.map((one) => (
            <Line key={one.id} label={`${agentOf(one.activeRun).name} is on ${workLabel(one)}`} agent onPress={() => openRun(one.activeRun!.id)} />
          ))}
          {pr && then.map((one, i) => <Line key={one.id} label={`${i === 0 ? "Then" : "After that"}: ${inShort(one).replace(/^[A-Z](?!laude)/, (c) => c.toLowerCase())} on ${workLabel(one)}`} onPress={() => open(one.id)} />)}
        </View>
      )}
    </Card>
  );
}

function Quiet({ label, says, disabled = false, onPress }: { label: string; says: string; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={says} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.quiet, (pressed || disabled) && styles.pressed]}>
      <Text style={[text.small, { color: theme.muted, fontWeight: "600" }]}>{label}</Text>
    </Pressable>
  );
}

function Line({ label, agent = false, onPress }: { label: string; agent?: boolean; onPress: () => void }) {
  const theme = useTheme();
  return (
    <Pressable accessibilityRole="button" hitSlop={4} onPress={onPress} style={({ pressed }) => [styles.row, styles.line, pressed && styles.pressed]}>
      {agent && <AgentMark state="working" />}
      <Text numberOfLines={2} style={[text.small, styles.grow, { color: agent ? theme.agent : theme.muted, fontWeight: agent ? "600" : "400" }]}>
        {label}
      </Text>
      <Icon name="chevron-right" size={14} color={theme.muted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  words: { gap: 4 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: "700", letterSpacing: -0.3 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  under: { alignItems: "center" },
  rest: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  // Each button is 44 high for the finger. The card need not grow by all of it.
  later: { marginVertical: -8 },
  quiet: { minHeight: 44, minWidth: 44, alignSelf: "flex-start", justifyContent: "center" },
  line: { minHeight: 36 },
  pressed: { opacity: 0.6 },
  grow: { flex: 1 },
});
