// Opens a pull request, inside the user's own fork, that adds the workflow the AI
// runs in. The user reviews and merges it on GitHub; PRPocket never merges.
import { FIX_WORKFLOW, type HeadRef } from "../../../packages/agents/src/index.ts";
import { detectTools, fixWorkflow } from "../../../packages/agents/src/workflow.ts";
import { GitHubError, type GitHubRest } from "../../../packages/github/src/index.ts";
import { ApiError } from "./errors.ts";
import { readingHome } from "./home.ts";
import type { RunDeps } from "./runs.ts";

export const SETUP_BRANCH = "prpocket/setup";
const MAX_BRANCHES = 9;
const PATH = `.github/workflows/${FIX_WORKFLOW}`;

export type SetupGitHub = Pick<
  GitHubRest,
  "getPull" | "getDefaultBranch" | "getBranchSha" | "getFile" | "listRoot" | "createBranch" | "putFile" | "findOwnPull" | "openOwnPull" | "findFork" | "getLogin"
>;

const refused = (error: unknown): boolean =>
  error instanceof GitHubError && !error.rateLimited && (error.status === 403 || error.status === 404);

export async function openSetupPull(
  deps: { pr: RunDeps["anyPr"]; github: () => Promise<SetupGitHub>; backend?: string },
  userId: string,
  prId: string,
): Promise<{ url: string; check: string | null }> {
  const row = /^[0-9a-f-]{36}$/i.test(prId) ? await deps.pr(userId, prId) : null;
  if (!row) throw new ApiError("not_found", "no such pull request");
  const github = await deps.github();
  // Never in the repository of whoever opened the PR, unless that is the user.
  const reading = row.role === "reviewer";
  const home = reading ? await readingHome(github, row, await github.getLogin()) : (await github.getPull(row)).head;
  if (!home) {
    throw new ApiError("setup_incomplete", reading ? `Fork ${row.owner}/${row.repo} on GitHub first.` : "The repository this PR came from no longer exists.");
  }
  const { owner, repo } = home;

  const [base, files, packageJson] = await Promise.all([
    github.getDefaultBranch(owner, repo),
    github.listRoot(owner, repo),
    github.getFile(owner, repo, "package.json"),
  ]);
  const tools = detectTools(files, packageJson);
  const sha = await github.getBranchSha({ owner, repo, branch: base });
  if (!sha) throw new ApiError("setup_incomplete", `${owner}/${repo} has no commits yet.`);
  // A branch left from an earlier setup would conflict with that setup's own merge. It stays, in case someone worked on it.
  let setup: HeadRef | null = null;
  let ready = false;
  for (let n = 1; n <= MAX_BRANCHES && !setup; n++) {
    const tried = { owner, repo, branch: n === 1 ? SETUP_BRANCH : `${SETUP_BRANCH}-${n}` };
    const tip = await github.getBranchSha(tried);
    const open = tip && (await github.findOwnPull(tried));
    if (open) return { url: open, check: tools.check };
    ready = tip === sha;
    if (!tip || ready) setup = tried;
  }
  if (!setup) throw new ApiError("invalid_request", `${owner}/${repo} has several old branches that start with ${SETUP_BRANCH}. Delete them on GitHub, then try again.`);
  if (!ready) {
    try {
      await github.createBranch(setup, sha);
    } catch (error) {
      if (refused(error)) throw new ApiError("setup_incomplete", `Install the PRPocket GitHub App on ${owner}/${repo} first.`);
      throw error;
    }
  }
  try {
    await github.putFile(setup, PATH, fixWorkflow(tools, deps.backend), "Add the PRPocket workflow");
  } catch (error) {
    if (refused(error)) {
      throw new ApiError(
        "setup_incomplete",
        "PRPocket needs permission to add workflow files. Accept its new permissions at https://github.com/settings/installations, then try again.",
      );
    }
    throw error;
  }
  const body = [
    "Adds the workflow PRPocket uses to run Claude, Codex or Gemini on your pull requests. It runs only when you start it from the app, with the key you saved for the one you chose.",
    "",
    tools.check
      ? `It runs \`${tools.check}\` to check each change. If that's the wrong command, edit the file.`
      : "No test command was recognised, so changes are made without running one. You can add one in the file.",
    "",
    "**After merging:** start new branches from the original project, not from this fork's default branch. Otherwise this file will show up in your pull requests.",
  ].join("\n");
  return { url: await github.openOwnPull(setup, base, "Set up PRPocket", body), check: tools.check };
}
