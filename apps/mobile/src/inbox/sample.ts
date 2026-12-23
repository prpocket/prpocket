// Made-up pull requests, shown until the /prs endpoint exists.
import type { PrSource, PrSummary } from "./types.ts";

const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

function pr(number: number, repo: string, title: string, badges: PrSummary["badges"], hours: number): PrSummary {
  const owner = "example-org";
  return {
    id: `sample-${number}`,
    owner,
    repo,
    number,
    title,
    url: `https://github.com/${owner}/${repo}/pull/${number}`,
    badges,
    updatedAt: ago(hours),
  };
}

async function noDetails(): Promise<never> {
  throw new Error("Sample pull requests have no details.");
}

export const samplePrSource: PrSource = {
  async list(_cursor, role) {
    if (role === "reviewer") return { syncedAt: new Date().toISOString(), items: [{ ...pr(231, "ui-kit", "Add a date picker", ["review_requested"], 3), role, author: "sample-user" }] };
    return {
      syncedAt: new Date().toISOString(),
      items: [
        pr(412, "weather-cli", "Add --units flag for imperial output", ["needs_reply", "ci_failing"], 2),
        {
          ...pr(87, "docs-site", "Fix broken anchor links in the install guide", ["ci_failing"], 5),
          activeRun: { id: "sample-run", state: "running", instruction: "Fix the failing link check.", createdAt: ago(0.1) },
        },
        pr(1530, "ui-kit", "Keep focus inside the dialog while it is open", ["conflict"], 26),
        pr(58, "parser", "Handle trailing commas in config files", ["approved"], 50),
        pr(19, "i18n", "Add Hindi translations for error messages", ["ci_waiting"], 75),
        pr(7, "old-tool", "Drop support for an old runtime", ["stale"], 24 * 40),
      ],
    };
  },
  get: noDetails,
  startRun: noDetails,
  openSetup: noDetails,
  updateBranch: noDetails,
  getRun: noDetails,
  getDiff: noDetails,
  confirmRun: noDetails,
  discardRun: noDetails,
  getFiles: noDetails,
  squash: noDetails,
  submitReview: noDetails,
  getCheckup: noDetails,
  listProjects: async () => ({ items: [], suggestions: [] }),
  addProject: noDetails,
  removeProject: noDetails,
  getBoard: noDetails,
  openPull: noDetails,
  openIssue: noDetails,
  listIssues: noDetails,
  getIssue: noDetails,
  forgetIssue: noDetails,
  answerIssue: noDetails,
  closeIssue: noDetails,
  getLabels: noDetails,
  changeLabels: noDetails,
  getManage: noDetails,
  findPeople: noDetails,
  setPerson: noDetails,
  setState: noDetails,
  getWaiting: noDetails,
  startWaiting: noDetails,
  me: async () => ({ login: "sample-user", installations: ["sample-user"] }),
  deleteAccount: noDetails,
  addPhone: noDetails,
  removePhone: noDetails,
  async refresh() {},
};
