// Manual check against the throwaway repos. Reads and one safe refused write; it never calls Claude.
// Usage: see docs/PLAN.md. Needs GITHUB_TOKEN and the LIVE_* variables below.
import { GitHubError, GitHubRest } from "../src/index.ts";

const env = (name: string): string => {
  const v = process.env[name];
  if (!v) throw new Error(`set ${name}`);
  return v;
};
const [owner, repo] = env("LIVE_REPO").split("/");
const github = new GitHubRest({ token: env("GITHUB_TOKEN") });
let failed = 0;
const check = (name: string, ok: boolean, detail = ""): void => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`);
  if (!ok) failed++;
};

check("default branch", (await github.getDefaultBranch(owner, repo)) === "main");
const sha = await github.getBranchSha({ owner, repo, branch: env("LIVE_BRANCH") });
check("branch sha matches GitHub", sha === env("LIVE_BRANCH_SHA"), String(sha).slice(0, 7));
check("missing branch is null", (await github.getBranchSha({ owner, repo, branch: "no/such-branch" })) === null);

const q = { owner, repo, workflow: "prpocket-fix.yml" };
const known = await github.findWorkflowRun({ ...q, title: env("LIVE_KNOWN_TITLE") });
check("known run found", known?.status === "completed" && known.url.startsWith("https://github.com/"), known?.conclusion ?? "");
check("unknown title is null", (await github.findWorkflowRun({ ...q, title: "PRPocket does-not-exist" })) === null);

const guarded = { owner, repo, branch: env("LIVE_GUARDED_BRANCH") };
const before = await github.getBranchSha(guarded);
try {
  await github.fastForwardBranch(guarded, env("LIVE_NOT_DESCENDANT_SHA"));
  check("non-fast-forward is refused", false, "GitHub accepted it");
} catch (e) {
  check("non-fast-forward is refused", e instanceof GitHubError && e.status === 422, e instanceof Error ? e.message : "");
}
check("refused move left the branch alone", (await github.getBranchSha(guarded)) === before);

// Starting the workflow on the default branch makes its first step fail before Claude runs.
const title = `PRPocket live-${Date.now()}`;
await github.startWorkflow({ ...q, ref: "main", inputs: { branch: "main", instruction: "live check", request_id: title.slice("PRPocket ".length) } });
let run = null;
for (let i = 0; i < 40 && run?.status !== "completed"; i++) {
  await new Promise((r) => setTimeout(r, 3000));
  run = await github.findWorkflowRun({ ...q, title });
}
check("started run is found and refused the default branch", run?.status === "completed" && run.conclusion === "failure", `${run?.conclusion ?? "not found"} ${run?.url ?? ""}`);
console.log(failed ? `${failed} check(s) failed` : "all checks passed");
process.exit(failed ? 1 : 0);
