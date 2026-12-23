// The one thing worth doing now on a pull request, decided by rules over what the app already knows.
import { type Agent, agentOf, AGENTS } from "../agents.ts";
import { type Attachment, attachChecks, attachComment, canRerun, CONFLICT, fitting, onlyAnswered, plainText, saidOf } from "./logic.ts";
import type { CheckupItem, PrDetail, PrThread, RunView } from "./types.ts";

/** What the page can carry out. `ask` only fills in the Ask Claude sheet: the user reads it and sends it. */
export type NextAction = { label: string } & (
  | { kind: "ask"; words: string; attachments: Attachment[] }
  | { kind: "run"; runId: string }
  | { kind: "tab"; tab: "Comments" | "Checks" }
  | { kind: "url"; url: string }
  | { kind: "update" | "squash" | "setup" | "review" | "rerun" | "manage" }
);

export interface NextStep {
  title: string;
  why: string;
  tone: "act" | "wait" | "good";
  action?: NextAction;
  /** Something else that may be right. */
  also?: NextAction;
}

const RERUN: NextAction = { kind: "rerun", label: "Run the checks again" };
const DAY = 86_400_000;
/** Asking again sooner than this reads as pushy. */
const NUDGE_DAYS = 7;
/** An older failure is history, not the next step. */
const RUN_MATTERS_MS = DAY;
const MAX_COMMENTS = 6;

const KEEP = "Keep the change small, follow the style of the code around it, and leave everything else as it is.";
const FIX_CONFLICT =
  "Merge the project's latest code into this branch and resolve the conflicts. Keep what this pull request does and what the project changed; where both touched the same lines, combine them instead of picking a side. Change nothing outside the conflicts. Afterwards check that no conflict markers are left and that the tests pass.";
export const FIX_CHECKS =
  `Find out why the checks below fail and fix the cause in this branch. Do not weaken, skip or delete a test to make it pass. ${KEEP} Run the checks you can before committing. If this branch did not cause a failure, say so instead of working around it.`;
export const FIX_REVIEW =
  `Make the changes a maintainer asked for in the review comments below. Do what each comment asks and no more. ${KEEP} Update or add tests where behaviour changes, and run them. If a comment is unclear or looks wrong, leave that part alone and say why.`;
/** On a step where the same words would lead nowhere again. */
export const EDIT_REQUEST = "Edit the request";
const FIX_BOT =
  `An automated reviewer left the comments below. Check each one against the code first, and fix only those that are right. ${KEEP} Run the tests afterwards, and say which comments you did not follow and why.`;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const nameOf = (login: string) => login.replace(/\[bot\]$/, "") || "a deleted user";
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const listed = (names: string[]) => (names.length > 2 ? `${names[0]} and ${names.length - 1} others` : names.join(" and "));

/** "3 days", or null when the time is missing or under an hour old. */
function waited(iso: string, now: number): string | null {
  const hours = Math.floor((now - Date.parse(iso)) / 3_600_000);
  if (!(hours >= 1)) return null;
  return hours < 24 ? plural(hours, "hour") : plural(Math.floor(hours / 24), "day");
}

/** A question wants an answer. "Could you rename this?" is a request that only looks like one. */
export function isQuestion(body: string): boolean {
  if (/```suggestion/.test(body)) return false;
  const own = plainText(body).split("\n").filter((l) => !l.startsWith(">")).join("\n").trim();
  return /\?[\s)"'.:]*$/.test(own) && !/\b(please|(can|could|would|will) you|can we|could we|should be|needs? to)\b/i.test(own);
}

/** Comments of conversations GitHub says are open, one entry per conversation, each ending with its latest comment. */
function openConversations(threads: readonly PrThread[]): PrThread[][] {
  const found = new Map<string, PrThread[]>();
  for (const t of threads) {
    if (t.conversation === undefined || t.resolved !== false) continue;
    found.set(t.conversation, [...(found.get(t.conversation) ?? []), t]);
  }
  return [...found.values()].map((c) => c.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
}

const latest = (threads: readonly PrThread[]): PrThread | undefined =>
  threads.reduce<PrThread | undefined>((a, b) => (!a || Date.parse(b.at) >= Date.parse(a.at) ? b : a), undefined);

/** Fills the sheet for asking, or leads to setup when the agent can't run yet. Leaves out what would not fit. */
function ask(pr: PrDetail, ai: Agent, label: string, words: string, wanted: (Attachment | null)[]): NextAction {
  if (!pr.setup.ready) return { kind: "setup", label: `Set up ${ai.name}` };
  return { kind: "ask", label, words, attachments: fitting(words, wanted) };
}

/** `run` is the latest one, `checkup` is null until it is loaded. `ai` is the user's choice, and `pr.setup` is about it. */
export function nextStep(pr: PrDetail, run: RunView | null, checkup: CheckupItem[] | null, now: number, ai: Agent = AGENTS.claude): NextStep | null {
  return pr.role === "reviewer" ? forReviewer(pr, now) : forAuthor(pr, run, checkup, now, ai);
}

function forAuthor(pr: PrDetail, run: RunView | null, checkup: CheckupItem[] | null, now: number, ai: Agent): NextStep {
  const failed = pr.checks.filter((c) => c.state === "failed");
  const running = pr.checks.filter((c) => c.state === "running").length;
  const behind = pr.behindBy ?? 0;
  const conflict = pr.badges.includes("conflict");
  const asker = pr.badges.includes("needs_reply") ? whoAsked(pr) : undefined;

  if (run?.state === "staged") {
    return { title: `Read ${agentOf(run).name}'s change`, why: `${doubts(run) ?? "It is finished but not on the pull request yet."} Nothing moves until you push it.`, tone: "act", action: { kind: "run", label: "Read the change", runId: run.id } };
  }
  if (run && (run.state === "queued" || run.state === "running" || run.state === "unknown")) {
    return { title: `Wait for ${agentOf(run).name}`, why: `${agentOf(run).name} has a run on this branch. A push now would make its change impossible to use.`, tone: "wait", action: { kind: "run", label: "See progress", runId: run.id } };
  }

  // A newer comment changes the task, so it goes before an old failure.
  if (run?.state === "failed" && now - Date.parse(run.createdAt) < RUN_MATTERS_MS && !isSettled(pr, run) && !(asker && Date.parse(asker.at) > Date.parse(run.createdAt))) {
    return afterFailure(pr, run, ai);
  }

  if (conflict) {
    const also = [
      failed.length > 0 && "The failing checks can't be trusted until it merges.",
      pr.badges.includes("needs_reply") && `${asker ? nameOf(asker.author) : "A maintainer"} is also waiting for an answer.`,
          ai.id !== "claude" && `${ai.name} can't make merges in PRPocket.`,
    ].filter(Boolean);
    return {
      title: "Resolve the merge conflict",
      why: [`This branch can't be merged into ${pr.baseBranch}${behind ? `, which is ${plural(behind, "commit")} ahead` : ""}.`, ...also].join(" "),
      tone: "act",
      // The others only edit files: their sandbox can't make a merge.
      action: ai.id === "claude" ? ask(pr, ai, "Ask Claude to merge", FIX_CONFLICT, [CONFLICT]) : { kind: "url", label: "Resolve it on GitHub", url: `${pr.url}/conflicts` },
    };
  }

  // Before updating the branch: a new commit would make the request look answered.
  if (pr.badges.includes("needs_reply")) return answer(pr, asker, now, ai);

  if (running > 0) {
    const bad = failed.length > 0 ? ` ${plural(failed.length, "has", "have")} failed so far.` : "";
    return { title: "Wait for the checks", why: `${plural(running, "check is", "checks are")} still running.${bad} Pushing now would start them all again.`, tone: "wait" };
  }

  if (failed.length > 0) {
    const what = failed.length === 1 ? `"${failed[0].name}" fails` : `${failed.length} checks fail`;
    if (pr.failure?.outside) {
      const which = failed.length === 1 ? `"${failed[0].name}"` : `${failed.length} checks`;
      return { title: "Run the checks again", why: `${which} failed because ${pr.failure.outside}. That is probably not your code, so there is nothing to fix.`, tone: "act", action: RERUN };
    }
    if (behind > 0) {
      return { title: "Update the branch first", why: `${what}, and ${pr.baseBranch} has ${plural(behind, "newer commit")}. The fix may already be there, and updating runs the checks again.`, tone: "act", action: { kind: "update", label: "Update branch" } };
    }
    if (pr.failure?.hidden) {
      const where = pr.failure.step ? ` at "${pr.failure.step}"` : "";
      return {
        title: failed.length === 1 ? "Look at the failing check" : "Look at the failing checks",
        why: `${what}${where}. This project doesn't show PRPocket the log. Open it first: if a download or a connection failed, it isn't your code and only needs another run.`,
        tone: "act",
        action: { kind: "tab", label: "See the checks", tab: "Checks" },
        also: ask(pr, ai, `Ask ${ai.name} to fix`, FIX_CHECKS, [attachChecks(pr.checks)]),
      };
    }
    const upToDate = pr.behindBy === 0 ? " No newer commits to take in were found, so it needs a look." : "";
    return { title: failed.length === 1 ? "Fix the failing check" : "Fix the failing checks", why: `${what}.${upToDate}`, tone: "act", action: ask(pr, ai, `Ask ${ai.name} to fix`, FIX_CHECKS, [attachChecks(pr.checks)]) };
  }

  const open = openConversations(pr.threads);
  if (pr.badges.includes("bot_review")) {
    const bots = pr.reviewers.filter((r) => r.isBot && r.state === "changes_requested").map((r) => r.login);
    const fromBot = (t: PrThread) => t.isBot && (bots.length === 0 || bots.some((b) => same(b, t.author)));
    const inOpen = open.filter((c) => fromBot(c[0])).map((c) => c[0]);
    const comments = inOpen.length > 0 ? inOpen : pr.threads.filter((t) => fromBot(t) && t.resolved !== true && plainText(t.body)).slice(-MAX_COMMENTS);
    const action: NextAction = comments.length > 0
      ? ask(pr, ai, `Ask ${ai.name} to check them`, FIX_BOT, comments.slice(0, MAX_COMMENTS).map(attachComment))
      : { kind: "url", label: "Open on GitHub", url: pr.url };
    const count = inOpen.length > 0 ? ` ${plural(inOpen.length, "conversation is", "conversations are")} open.` : "";
    return { title: "Go through the bot review", why: `${listed(bots.map(nameOf)) || "A bot"} asked for changes.${count} Bots are often wrong, so check before you follow.`, tone: "act", action };
  }

  const waiting = pr.checks.filter((c) => c.state === "waiting_approval").length;
  if (waiting > 0) {
    return { title: "Wait for a maintainer to start the checks", why: `${plural(waiting, "check needs", "checks need")} a maintainer's approval to run. You can't start ${waiting === 1 ? "it" : "them"} yourself.`, tone: "wait" };
  }

  // The user's own login isn't known here. The branch owner is the best sign of it.
  const unanswered = open.map((c) => c[c.length - 1]).filter((t) => !same(t.author, pr.head.owner));
  if (unanswered.length > 0) {
    const people = unanswered.filter((t) => !t.isBot);
    const from = [...new Set((people.length > 0 ? people : unanswered).map((t) => nameOf(t.author)))];
    return {
      title: `Check ${plural(unanswered.length, "open conversation")}`,
      why: `The last word is from ${listed(from)}. If your commits already deal with it, reply or resolve it so reviewers can tell.`,
      tone: "act",
      action: { kind: "tab", label: "Read comments", tab: "Comments" },
    };
  }

  const approved = pr.badges.includes("approved");
  const requested = pr.reviewers.filter((r) => !r.isBot && r.state === "changes_requested").map((r) => nameOf(r.login));

  if (approved && behind > 0) {
    return { title: "Update the branch", why: `It is approved and ${plural(behind, "commit")} behind ${pr.baseBranch}. Update it once now, and the checks run on the latest code before a merge.`, tone: "act", action: { kind: "update", label: "Update branch" } };
  }
  // Not while a reviewer is comparing against what they already read.
  if (pr.oneCommit?.wanted && pr.oneCommit.commits > 1 && requested.length === 0) {
    const again = approved ? " Some projects ask for approval again after that." : "";
    return { title: "Combine the commits", why: `This project asks for one commit, and the pull request has ${pr.oneCommit.commits}. Nothing else is pending.${again}`, tone: "act", action: { kind: "squash", label: "Combine into one" } };
  }

  // Updating before approval is advice this card argues against.
  const warning = checkup?.find((i) => i.status === "warn" && !/behind|up.to.date/i.test(`${i.id} ${i.title}`));
  if (warning) {
    const action: NextAction | undefined = warning.ask
      ? ask(pr, ai, `Ask ${ai.name}`, `${warning.ask}\n\n${KEEP}`, [])
      : warning.url ? { kind: "url", label: "Open on GitHub", url: warning.url } : undefined;
    return { title: warning.title, why: warning.detail, tone: "act", ...(action && { action }) };
  }

  if (approved) {
    const by = pr.reviewers.filter((r) => !r.isBot && r.state === "approved").map((r) => nameOf(r.login));
    const checks = pr.checks.length > 0 ? "the checks passed" : "no checks are reported";
    return { title: "Ready to merge", why: `${by.length > 0 ? `${listed(by)} approved it` : "It is approved"} and ${checks}. A maintainer merges it, so there is nothing for you to do.`, tone: "good" };
  }
  return waitForReview(pr, requested, behind, now);
}

/** The run was about checks that pass now, or that are known to need only another run. */
function isSettled(pr: PrDetail, run: RunView): boolean {
  if (pr.checks.length === 0 || !/\n\nFailing checks: /.test(run.instruction)) return false;
  return !pr.checks.some((c) => c.state === "failed") || pr.failure?.outside !== undefined;
}

/** A run that changed nothing, about checks that all pass by now. */
export const isOver = (pr: PrDetail, run: RunView): boolean => run.state === "failed" && isSettled(pr, run) && !pr.checks.some((c) => c.state === "failed");

/** What the agent's own report says isn't finished. */
function doubts({ report, agent }: RunView): string | null {
  if (!report) return null;
  const left = report.items.filter((i) => i.status !== "done").length;
  const found = [
    report.tests?.result === "failed" && "the tests failed",
    left > 0 && `${plural(left, "thing is", "things are")} not fully done`,
    report.unsure.length > 0 && "there is something to check",
  ].filter((x) => typeof x === "string");
  return found.length > 0 ? `${agentOf({ agent }).name} says ${listed(found)}.` : null;
}

/** Where the output starts that the server added for the failing checks. */
export const CHECK_OUTPUT = /\n\nOutput of the failing check "/;

function afterFailure(pr: PrDetail, run: RunView, ai: Agent): NextStep {
  /** Who did it. The user may have chosen another one since. */
  const { name, secret } = agentOf(run);
  const reason = plainText(run.reason ?? "");
  const open: NextAction = { kind: "run", label: "See what happened", runId: run.id };
  // The server added the checks' output. It adds fresh output again when the checks are attached.
  const cut = run.instruction.search(CHECK_OUTPUT);
  const words = cut < 0 ? run.instruction : run.instruction.slice(0, cut).replace(/\n\nFailing checks: .*$/, "");
  const again = (label: string) => ask(pr, ai, label, words, cut < 0 ? [] : [attachChecks(pr.checks)]);

  // The agent's own words come first: they may mention anything the patterns below look for.
  if (onlyAnswered(run)) return { title: `Read ${name}'s answer`, why: "You asked a question, so nothing was changed.", tone: "act", action: { ...open, label: "Read it" } };
  const own = saidOf(reason);
  if (own !== null) {
    const said = own.trim().replace(/\s+/g, " ");
    return { title: `Read why ${name} changed nothing`, why: `${name} said: "${said.length > 160 ? `${said.slice(0, 157).trimEnd()}...` : said}"`, tone: "act", action: open, ...(canRerun(pr, run) && { also: RERUN }) };
  }
  if (reason.includes(secret)) {
    return { title: `Check the ${name} key`, why: `The last run failed because of the key saved on GitHub as ${secret}. Another try fails the same way until that is solved.`, tone: "act", action: open };
  }
  if (/has reached its limit/.test(reason)) {
    return { title: `Wait for your ${name} limit`, why: reason, tone: "wait", action: again("Try again") };
  }
  if (/GitHub App on|Actions turned off/.test(reason)) {
    return { title: `Finish the ${name} setup`, why: reason, tone: "act", action: { kind: "setup", label: "Open setup" } };
  }
  if (/default branch/.test(reason)) {
    return { title: "Use another branch", why: reason, tone: "act", action: open };
  }
  if (/stopped before it finished/.test(reason)) {
    return { title: `Try ${ai.name} again`, why: "The last run was cancelled on GitHub or took too long. If you didn't cancel it, ask for one part of the task at a time.", tone: "act", action: again(EDIT_REQUEST) };
  }
  if (/never started|did not start|had not started|rate limit|ended as (cancelled|startup_failure)/i.test(reason)) {
    return { title: `Try ${ai.name} again`, why: "The last run was cut short before it could finish. The task itself was not the problem.", tone: "act", action: again("Try again") };
  }
  if (/timed_out/.test(reason)) {
    return { title: "Ask for something smaller", why: "The last run hit its time limit. Ask for one part of the task at a time.", tone: "act", action: again(EDIT_REQUEST) };
  }
  if (/pushed no new commit/.test(reason)) {
    return { title: `Ask ${ai.name} more precisely`, why: "The last run finished without a change. Name the file and the result you expect.", tone: "act", action: again(EDIT_REQUEST) };
  }
  return { title: "Look at the failed run", why: "The last run failed without a clear reason. Its log on GitHub may say why.", tone: "act", action: open };
}

/** Whoever wrote last, leaving out the branch's owner and, when others spoke, those who already approved. */
function whoAsked(pr: PrDetail): PrThread | undefined {
  const others = pr.threads.filter((t) => !t.isBot && !same(t.author, pr.head.owner) && plainText(t.body));
  const content = pr.reviewers.filter((r) => r.state === "approved").map((r) => r.login);
  return latest(others.filter((t) => !content.some((l) => same(l, t.author)))) ?? latest(others);
}

function answer(pr: PrDetail, asker: PrThread | undefined, now: number, ai: Agent): NextStep {
  if (!asker) {
    return { title: "Answer the maintainer", why: "A maintainer is waiting for you, but their comment has no text to show here.", tone: "act", action: { kind: "url", label: "Open on GitHub", url: pr.url } };
  }
  const name = nameOf(asker.author);
  const time = waited(asker.at, now);
  const since = time ? `has waited ${time} for an answer` : "wrote within the last hour";
  if (isQuestion(asker.body)) {
    return { title: `Reply to ${name}`, why: `${name} ${since}. It reads like a question, so it needs your words, not a code change.`, tone: "act", action: { kind: "url", label: "Reply on GitHub", url: asker.url } };
  }
  const open = openConversations(pr.threads).filter((c) => !c[0].isBot && !same(c[c.length - 1].author, pr.head.owner));
  const failing = attachChecks(pr.checks);
  const count = open.length > 0 ? ` ${plural(open.length, "conversation is", "conversations are")} open.` : "";
  const checks = failing ? ` ${failing.title} can be fixed in the same change.` : "";
  return {
    title: `Do what ${name} asked`,
    why: `${name} ${since}.${count}${checks}`,
    tone: "act",
    action: ask(pr, ai, `Ask ${ai.name}`, failing ? `${FIX_REVIEW} Also fix the failing checks, without weakening any test.` : FIX_REVIEW, [
      attachComment(asker),
      ...open.map((c) => attachComment(c[0])).slice(0, MAX_COMMENTS - 1),
      failing,
    ]),
  };
}

function waitForReview(pr: PrDetail, requested: string[], behind: number, now: number): NextStep {
  const asked = pr.reviewers.filter((r) => !r.isBot && r.state === "requested").map((r) => nameOf(r.login));
  const who = listed(requested.length > 0 ? requested : asked) || "a maintainer";
  if (pr.draft) {
    return { title: "Mark it as ready", why: "It is still a draft, so reviewers think you are working on it. When you are done, tell them under Manage.", tone: "act", action: { kind: "manage", label: "Open Manage" } };
  }
  const quiet = Math.floor((now - Date.parse(pr.updatedAt)) / DAY);
  const story = requested.length > 0 ? `You have answered since ${who} asked for changes.` : pr.checks.length > 0 ? "The checks passed and nobody is waiting for you." : "Nobody is waiting for you.";
  if (quiet >= NUDGE_DAYS) {
    return { title: requested.length > 0 ? `Ask ${who} to look again` : "Send a polite reminder", why: `${story} Nothing has happened for ${quiet} days, so one short, friendly message is fine.`, tone: "act", action: { kind: "url", label: "Open on GitHub", url: pr.url } };
  }
  const update = behind > 0 ? ` It is ${plural(behind, "commit")} behind ${pr.baseBranch}, but leave that until it is approved: updating restarts every check.` : "";
  return { title: `Wait for ${who}`, why: `${story}${update || " There is nothing to do now."}`, tone: "wait" };
}

function forReviewer(pr: PrDetail, now: number): NextStep | null {
  const author = pr.author ? nameOf(pr.author) : "the author";
  const failed = pr.checks.filter((c) => c.state === "failed");
  const requested = pr.badges.includes("review_requested");
  const fresh = pr.badges.includes("new_commits");

  // The code is about to change, so a review now would be done twice.
  if (pr.badges.includes("conflict") || failed.length > 0) {
    const problem = pr.badges.includes("conflict") ? `It conflicts with ${pr.baseBranch}` : failed.length === 1 ? `"${failed[0].name}" fails` : `${failed.length} checks fail`;
    return { title: `Wait for ${author}`, why: `${problem}, so the code will probably change.${requested ? " Your review was requested, but it is better spent after that." : ""}`, tone: "wait", ...((requested || fresh) && { action: { kind: "review", label: "Review anyway" } as const }) };
  }
  if (requested) {
    return { title: "Review this pull request", why: `Your review was requested on ${author === "the author" ? "this change" : `${author}'s change`}, and you have not reviewed it since.`, tone: "act", action: { kind: "review", label: "Start review" } };
  }
  if (fresh) {
    return { title: "Look again", why: `There are new commits since your last review${pr.author ? ` of ${author}'s change` : ""}.`, tone: "act", action: { kind: "review", label: "Review again" } };
  }
  const waiting = pr.checks.filter((c) => c.state === "waiting_approval").length;
  if (waiting > 0) {
    return { title: "Checks need a maintainer", why: `${plural(waiting, "check waits", "checks wait")} for approval to run. If you maintain this project, read the change first: starting them runs its code.`, tone: "act", action: { kind: "tab", label: "See checks", tab: "Checks" } };
  }
  const critics = pr.reviewers.filter((r) => !r.isBot && r.state === "changes_requested").map((r) => nameOf(r.login));
  if (critics.length > 0) {
    return { title: `Wait for ${author}`, why: `${listed(critics)} asked for changes, and there is nothing new for you to read.`, tone: "wait" };
  }
  if (pr.badges.includes("approved")) return { title: "Nothing left to review", why: "It is approved, and no check fails.", tone: "good" };
  if (!pr.reviewers.some((r) => !r.isBot)) {
    return { title: "Review this pull request", why: `Nobody has reviewed ${author === "the author" ? "it" : `${author}'s change`} yet.`, tone: "act", action: { kind: "review", label: "Start review" } };
  }
  const last = latest(pr.threads.filter((t) => !t.isBot));
  if (last && pr.author) {
    const time = waited(last.at, now);
    return same(last.author, pr.author)
      ? { title: `Read ${author}'s reply`, why: `${author} wrote last${time ? `, ${time} ago` : ""}.`, tone: "act", action: { kind: "tab", label: "Read comments", tab: "Comments" } }
      : { title: `Wait for ${author}`, why: `${nameOf(last.author)} wrote last${time ? `, ${time} ago` : ""}, and ${author} has not answered.`, tone: "wait" };
  }
  return null;
}
