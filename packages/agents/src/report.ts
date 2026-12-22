// Claude ends a run with labelled lines. Reading them is lenient: words without
// labels, such as those from an older workflow, become the summary.

export interface ReportItem {
  status: "done" | "partly" | "not_done";
  text: string;
}

export interface RunReport {
  summary: string;
  items: ReportItem[];
  tests?: { result: "passed" | "failed" | "not_run"; note?: string };
  /** What Claude wants the user to look at before pushing. */
  unsure: string[];
}

const LABEL = /^[\s>*_#-]*(SUMMARY|DONE|PARTLY|NOT DONE|TESTS|UNSURE)[*_]*\s*:[*_]*\s*(.*)$/;
/** Claude saving its work on the staging branch. To the user, "pushed" would mean their own branch. */
const HOUSEKEEPING = /^(commit|push)[\s\S]*(prpocket\/fix-|git push|staging branch)/i;
const NOTHING = /^(none|nothing|n\/a|no|-)?\.?$/i;

export function readReport(note: string): RunReport {
  const report: RunReport = { summary: "", items: [], unsure: [] };
  const summary: string[] = [];
  // Each entry collects the lines up to the next label.
  let into: string[] = summary;
  const entries: { label: string; lines: string[] }[] = [];
  for (const line of note.replace(/\r\n/g, "\n").split("\n")) {
    const found = LABEL.exec(line);
    if (!found) {
      into.push(line);
    } else if (found[1] === "SUMMARY") {
      into = summary;
      into.push(found[2]);
    } else {
      into = [found[2]];
      entries.push({ label: found[1], lines: into });
    }
  }
  report.summary = summary.join("\n").trim();
  for (const { label, lines } of entries) {
    const text = lines.join("\n").trim();
    if (label === "TESTS") {
      const [, word, rest] = /^[*_]*(passed|failed|not run)\b[*_]*[\s.:,;—–-]*([\s\S]*)$/i.exec(text) ?? [];
      if (word) {
        const result = word.toLowerCase().replace(" ", "_") as "passed" | "failed" | "not_run";
        report.tests = { result, ...(rest ? { note: rest } : {}) };
      } else if (text) report.unsure.push(`Tests: ${text}`);
    } else if (NOTHING.test(text) || (label === "DONE" && HOUSEKEEPING.test(text))) continue;
    else if (label === "UNSURE") report.unsure.push(text);
    else report.items.push({ status: label === "DONE" ? "done" : label === "PARTLY" ? "partly" : "not_done", text });
  }
  return report;
}

/** The same report as plain sentences, for places that only show text. */
export function sayReport(note: string): string {
  const { summary, items, unsure } = readReport(note);
  const left = items.filter((i) => i.status !== "done").map((i) => `${i.status === "partly" ? "Partly done" : "Not done"}: ${i.text}`);
  return [summary, ...left, ...unsure].filter(Boolean).join("\n") || note.trim();
}
