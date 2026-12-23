import { AGENT_IDS, type AgentId, AGENTS, TAKES_AGENT } from "./agents.ts";
import { FIX_WORKFLOW, stagingBranchFor } from "./index.ts";
import { WORKFLOW_VERSION } from "./workflow.ts";

/** Read-only GitHub calls needed to check a fork. */
export interface ForkInspector {
  /** A file on the default branch, or null when it is not there. */
  getFile(owner: string, repo: string, path: string): Promise<string | null>;
  /** GitHub's state for a workflow ("active", "disabled_fork"...), or null if unknown to Actions. */
  getWorkflowState(owner: string, repo: string, workflow: string): Promise<string | null>;
  /** Names only, never values. Null when the token may not list them. */
  listSecretNames(owner: string, repo: string): Promise<string[] | null>;
}

export interface SetupCheck {
  id: "app-access" | "workflow-file" | "workflow-version" | "actions" | "secret" | "claude-app";
  status: "ok" | "missing" | "unknown";
  message: string;
}

export interface SetupReport {
  /** True when nothing is known to be missing for Claude. "unknown" checks may still fail a run. For the others, see `readyFor`. */
  ready: boolean;
  /** The workflow works, but a newer one is available. */
  outdated?: boolean;
  /** Which of our versions the workflow is. 0 when it doesn't say. */
  version?: number;
  /** The agents that have a key here. Missing when the names of secrets can't be read. */
  agents?: AgentId[];
  checks: SetupCheck[];
}

const SECRETS = AGENTS.claude.secrets;

/** Whether this agent can work there. Claude also runs on older copies of the workflow. */
export function readyFor(setup: SetupReport, agent: AgentId): boolean {
  if (agent === "claude") return setup.ready;
  return (
    setup.checks.every((c) => c.id === "secret" || c.id === "claude-app" || c.status !== "missing") &&
    (setup.version ?? 0) >= TAKES_AGENT && (setup.agents ?? []).includes(agent)
  );
}

/** What is missing for this agent, in words for the user. */
export function missingFor(setup: SetupReport, agent: AgentId): string {
  const { name, secrets } = AGENTS[agent];
  const found = setup.checks.filter((c) => c.status === "missing" && (agent === "claude" || c.id !== "secret")).map((c) => c.message);
  if (agent !== "claude") {
    if (setup.checks.some((c) => c.id === "workflow-file" && c.status === "ok") && (setup.version ?? 0) < TAKES_AGENT) found.push(`${name} needs the newer PRPocket workflow. Update it on the setup page.`);
    if (setup.agents && !setup.agents.includes(agent)) found.push(`Save ${secrets.join(" or ")} as an Actions secret on your fork.`);
  }
  return found.join(" ");
}
const PATH = `.github/workflows/${FIX_WORKFLOW}`;

export async function checkForkSetup(github: ForkInspector, owner: string, repo: string): Promise<SetupReport> {
  const [file, state, secrets] = await Promise.all([
    github.getFile(owner, repo, PATH),
    github.getWorkflowState(owner, repo, FIX_WORKFLOW),
    github.listSecretNames(owner, repo),
  ]);
  const checks: SetupCheck[] = [];
  const add = (id: SetupCheck["id"], status: SetupCheck["status"], message: string) =>
    checks.push({ id, status, message });

  // Our GitHub App may read secret names, so a refusal means it isn't installed there.
  if (secrets === null) add("app-access", "missing", "Install the PRPocket GitHub App on this repository.");
  else add("app-access", "ok", "PRPocket can work in this repository.");

  if (file === null) {
    add("workflow-file", "missing", `Add ${PATH} to your fork's default branch.`);
  } else {
    add("workflow-file", "ok", "The workflow is on the default branch.");
    // The parts the adapter relies on. Other edits, such as the test command, are fine.
    const text = file.replace(/\r\n/g, "\n");
    const current =
      text.includes(`git switch -c "${stagingBranchFor("${{ inputs.request_id }}")}"`) &&
      /^\s*persist-credentials: false$/m.test(text);
    if (current) add("workflow-version", "ok", "The workflow works with this version of PRPocket.");
    else add("workflow-version", "missing", `Your ${FIX_WORKFLOW} is out of date. Copy the latest template over it.`);

    if (state === "active") add("actions", "ok", "Actions can run the workflow.");
    else add("actions", "missing", "Enable Actions, and this workflow, in your fork's Actions tab.");
  }

  if (secrets === null) add("secret", "unknown", `Could not list secrets. Check that ${SECRETS.join(" or ")} is saved.`);
  else if (SECRETS.some((name) => secrets.includes(name))) add("secret", "ok", "A Claude credential is saved.");
  else add("secret", "missing", `Save ${SECRETS.join(" or ")} as an Actions secret on your fork.`);

  // A user's token cannot ask whether a third-party app is installed.
  add("claude-app", "unknown", "Make sure the Claude GitHub App has access to this fork: https://github.com/apps/claude");

  const outdated = file !== null && !file.includes(WORKFLOW_VERSION);
  const version = Number(/^# prpocket-workflow: (\d+)\s*$/m.exec(file ?? "")?.[1] ?? 0);
  const agents = secrets === null ? {} : { agents: AGENT_IDS.filter((id) => AGENTS[id].secrets.some((name) => secrets.includes(name))) };
  return { ready: checks.every((c) => c.status !== "missing"), outdated, version, ...agents, checks };
}
