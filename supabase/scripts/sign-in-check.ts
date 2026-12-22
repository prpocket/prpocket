// Walks through a real sign-in against the deployed functions, the way the app will.
// Usage: see docs/SETUP.md. Prints no tokens.
import { createInterface } from "node:readline/promises";
import { randomToken, sha256 } from "../functions/_shared/crypto.ts";

const url = process.env.SUPABASE_URL ?? "https://tgmrmvkmsewhfxnfzqwf.supabase.co";
const key = process.env.SUPABASE_PUBLISHABLE_KEY;
if (!key) throw new Error("set SUPABASE_PUBLISHABLE_KEY (see docs/SETUP.md)");

const call = async (path: string, init: RequestInit = {}): Promise<any> => {
  const r = await fetch(url + path, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path} ${r.status}: ${JSON.stringify(body.error ?? body.msg ?? body)}`);
  return body;
};

const verifier = randomToken();
console.log(`
1. Open a new browser tab, press F12, open the Network tab and tick "Preserve log".
2. Paste this address into that tab and approve:

${url}/functions/v1/auth-start?challenge=${await sha256(verifier)}

3. The browser can't open prpocket://, so the page will seem to do nothing.
   In the Network list click "auth-callback...", and copy the "location" response header.
`);
const input = createInterface({ input: process.stdin, output: process.stdout });
const location = (await input.question("Paste it here within 2 minutes: ")).trim();
input.close();
const code = new URL(location).searchParams.get("code");
if (!code) throw new Error("no code in that address");

const json = { "Content-Type": "application/json" };
const { tokenHash } = await call("/functions/v1/auth-exchange", { method: "POST", headers: json, body: JSON.stringify({ code, verifier }) });
console.log("PASS  code exchanged");
const session = await call("/auth/v1/verify", {
  method: "POST",
  headers: { ...json, apikey: key },
  body: JSON.stringify({ type: "magiclink", token_hash: tokenHash }),
});
console.log("PASS  session created");
const me = await call("/functions/v1/me", { headers: { Authorization: `Bearer ${session.access_token}` } });
console.log(`PASS  /me  login=${me.login} installations=${me.installations.join(",") || "none"}`);

const auth = { Authorization: `Bearer ${session.access_token}` };
const list = await call("/functions/v1/prs", { headers: auth });
console.log(`PASS  /prs  ${list.items.length} open public PR(s), synced ${list.syncedAt}`);
for (const pr of list.items.slice(0, 10)) console.log(`      ${pr.owner}/${pr.repo}#${pr.number}  [${pr.badges.join(", ")}]  ${pr.title}`);
if (list.items.length) {
  const one = await call(`/functions/v1/prs/${list.items[0].id}`, { headers: auth });
  console.log(`PASS  /prs/:id  ${one.threads.length} comment(s), ${one.checks.length} check(s), setup ready=${one.setup.ready}`);
}
