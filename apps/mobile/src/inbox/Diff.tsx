import { memo, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { MONO, useTheme } from "../theme";
import { Icon, text } from "../ui";
import { type DiffLine, parsePatch } from "./logic";
import { isWorkflow } from "./review";
import type { RunDiff } from "./types";
import { showHidden } from "./visible";

type File = RunDiff["files"][number];

/** Longer files start closed, so the page opens quickly. */
export const OPEN_LINES = 150;

/** A file's name and size. Without `onToggle` there is nothing to open. */
export function FileHeader({ file, open, onToggle }: { file: File; open: boolean; onToggle?: () => void }) {
  const theme = useTheme();
  const path = showHidden(file.path);
  const slash = path.lastIndexOf("/") + 1;
  return (
    <>
      <Pressable
        accessibilityRole={onToggle ? "button" : "text"}
        accessibilityState={onToggle ? { expanded: open } : undefined}
        accessibilityLabel={`${path}, ${file.additions} added, ${file.deletions} removed`}
        disabled={!onToggle}
        onPress={onToggle}
        style={styles.header}
      >
        <Icon name={!onToggle ? "file" : open ? "chevron-down" : "chevron-right"} color={theme.muted} />
        <View style={styles.grow}>
          <Text style={[text.strong, { color: theme.text }]}>{path.slice(slash)}</Text>
          {slash > 0 && <Text style={[styles.folder, { color: theme.muted }]}>{path.slice(0, slash - 1)}</Text>}
        </View>
        <Text style={[styles.count, { color: theme.success }]}>+{file.additions}</Text>
        <Text style={[styles.count, { color: theme.danger }]}>−{file.deletions}</Text>
      </Pressable>
      {isWorkflow(file.path) && (
        <Text style={[text.small, styles.note, { color: theme.warning }]}>This changes what runs automatically in the repository.</Text>
      )}
      {file.note && <Text style={[text.small, styles.note, { color: theme.warning }]}>{showHidden(file.note)}</Text>}
    </>
  );
}

export function DiffFile({ file, wrap, closed = false }: { file: File; wrap: boolean; closed?: boolean }) {
  const theme = useTheme();
  const lines = useMemo(() => (file.patch === undefined ? null : parsePatch(file.patch)), [file.patch]);
  const [open, setOpen] = useState(!closed && lines !== null && lines.length <= OPEN_LINES);

  return (
    <View style={[styles.file, { backgroundColor: theme.card, borderColor: theme.border }]}>
      <FileHeader file={file} open={open} onToggle={() => setOpen(!open)} />
      {open && lines === null && <Text style={[text.small, styles.note, { color: theme.muted }]}>Too large to show here. Read it on GitHub.</Text>}
      {open &&
        lines !== null &&
        (wrap ? (
          <View>{lines.map((line, i) => <Line key={i} line={line} wrap />)}</View>
        ) : (
          <ScrollView horizontal>
            <View style={styles.wide}>{lines.map((line, i) => <Line key={i} line={line} />)}</View>
          </ScrollView>
        ))}
    </View>
  );
}

const SIGN: Record<DiffLine["kind"], string> = { add: "+", del: "−", context: " ", hunk: "", note: "" };

export const Line = memo(function Line({ line, wrap = false, selectable = true }: { line: DiffLine; wrap?: boolean; selectable?: boolean }) {
  const { diff, text: plain, muted } = useTheme();
  const [background, color] =
    line.kind === "add" ? [diff.add, diff.addText]
    : line.kind === "del" ? [diff.del, diff.delText]
    : line.kind === "hunk" ? [diff.hunk, diff.hunkText]
    : [undefined, line.kind === "note" ? muted : plain];
  return (
    <View style={[styles.line, { backgroundColor: background }]}>
      <Text style={[styles.gutter, { color: muted }]}>{line.number ?? ""}</Text>
      <Text style={[styles.sign, { color }]}>{SIGN[line.kind]}</Text>
      <Text selectable={selectable} style={[styles.code, wrap && styles.grow, { color }]}>
        {line.text || " "}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  file: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 22, overflow: "hidden" },
  header: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, minHeight: 52 },
  grow: { flex: 1 },
  folder: { fontSize: 13 },
  count: { fontSize: 14, fontWeight: "700", fontVariant: ["tabular-nums"] },
  note: { paddingHorizontal: 14, paddingBottom: 12 },
  wide: { minWidth: "100%" },
  line: { flexDirection: "row", paddingRight: 12 },
  gutter: { width: 40, textAlign: "right", fontFamily: MONO, fontSize: 11, lineHeight: 20 },
  sign: { width: 20, textAlign: "center", fontFamily: MONO, fontSize: 13, lineHeight: 20 },
  code: { fontFamily: MONO, fontSize: 13, lineHeight: 20 },
});
