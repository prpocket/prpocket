// Checks what a real PRPocket GitHub App user token can read. Read-only.
// Usage: see docs/SETUP.md. The token is kept in memory and never printed.
import { GitHubRest } from "../src/index.ts";

const env = (name: string, fallback?: string): string => {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`set ${name} (see docs/SETUP.md)`);
  return v;
};
const clientId = env("GITHUB_APP_CLIENT_ID");
const [upOwner, upRepo] = env("LIVE_UPSTREAM", "prpocket/fork-test").split("/");
const [forkOwner, forkRepo] = env("LIVE_FORK", "YousufFFFF/fork-test").split("/");

const form = async (url: string, body: Record<string, string>): Promise<any> =>
  (await fetch(url, { method: "POST", headers: { Accept: "application/json" }, body: new URLSearchParams(body) })).json();

const device = await form("https://github.com/login/device/code", { client_id: clientId });
if (!device.device_code) throw new Error(`could not start sign-in: ${device.error ?? "is Device Flow enabled?"}`);
console.log(`Open ${device.verification_uri} and enter the code ${device.user_code}`);

let token = "";
let wait = device.interval ?? 5;
const deadline = Date.now() + device.expires_in * 1000;
while (!token && Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, wait * 1000));
  const reply = await form("https://github.com/login/oauth/access_token", {
    client_id: clientId,
    device_code: device.device_code,
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
  });
  if (reply.access_token) {
    token = reply.access_token;
    console.log(`Signed in. Token expires: ${reply.expires_in ? reply.expires_in / 3600 + " hours" : "never (turn expiry on)"}`);
  } else if (reply.error === "slow_down") wait += 5;
  else if (reply.error !== "authorization_pending") throw new Error(`sign-in failed: ${reply.error}`);
}
if (!token) throw new Error("sign-in timed out");

const get = async (path: string): Promise<any> => {
  const r = await fetch(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "User-Agent": "PRPocket" },
  });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
};
let failed = 0;
const check = async (name: string, run: () => Promise<string>): Promise<void> => {
  try {
    console.log(`PASS  ${name}  ${await run()}`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}  ${e instanceof Error ? e.message : e}`);
  }
};

const up = `/repos/${upOwner}/${upRepo}`;
let headSha = "";
await check("upstream PR (app not installed)", async () => {
  headSha = (await get(`${up}/pulls/1`)).head.sha;
  return headSha.slice(0, 7);
});
await check("upstream PR comments", async () => `${(await get(`${up}/issues/1/comments`)).length} read`);
await check("upstream check runs", async () => `${(await get(`${up}/commits/${headSha}/check-runs`)).total_count} read`);
await check("search for my PRs", async () => {
  const login = (await get("/user")).login;
  const found = await get(`/search/issues?q=${encodeURIComponent(`is:pr is:open author:${login}`)}&per_page=100`);
  const seen = found.items.some((i: any) => i.repository_url.endsWith(`/${upOwner}/${upRepo}`));
  if (!seen) throw new Error(`${found.total_count} found, but none from ${upOwner}/${upRepo}`);
  return `${found.total_count} found`;
});

const github = new GitHubRest({ token });
await check("fork workflow state", async () => {
  const state = await github.getWorkflowState(forkOwner, forkRepo, "prpocket-fix.yml");
  if (!state) throw new Error("not found");
  return state;
});
await check("fork secret names", async () => {
  const names = await github.listSecretNames(forkOwner, forkRepo);
  if (!names) throw new Error("not permitted: is the app installed on the fork with Secrets: read?");
  return `${names.length} listed`;
});
console.log(failed ? `${failed} check(s) failed` : "all checks passed");
process.exit(failed ? 1 : 0);
