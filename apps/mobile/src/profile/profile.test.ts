import assert from "node:assert/strict";
import { test } from "node:test";
import { dayName, isPerson, mergedUrl, monthsOf, offsetOf, type Profile, readProfile, shareText, short, spokenYear, streaksOf, withCommas } from "./profile.ts";

const contributions = { from: "2026-01-04", counts: [0, 2, 1], levels: "021", total: 1407, reviews: 1, hasPrivate: false };
const pulls = { opened: 9, merged: 8, elsewhere: 5, projectCount: 4, counted: 5, projects: ["a", "b", "c", "d"].map((repo) => ({ owner: "hubot", repo, merged: 1, stars: 2 })) };
const profile: Profile = {
  login: "octocat", isYou: true, name: "Mona Lisa", followers: 5, pinnedByStars: false, recent: [], organizations: ["prpocket"], contributions, pulls,
  pinned: [{ owner: "octocat", repo: "notes-app", stars: 3, forks: 0, isFork: false, language: "Rust", color: "dea584" }],
};

test("a profile is read as it is, and its broken parts are left out", () => {
  assert.deepEqual(readProfile(profile), profile);
  const broken = readProfile({ ...profile, name: 7, followers: -1, website: "", pinned: [{ owner: "a" }, null, profile.pinned[0]], contributions: { ...contributions, levels: "0" }, pulls: { ...pulls, merged: "8" }, organizations: undefined })!;
  assert.deepEqual(Object.keys(broken).sort(), ["isYou", "login", "pinned", "pinnedByStars", "recent"]);
  assert.equal(broken.pinned.length, 1);
  assert.equal(readProfile({ ...profile, contributions: { ...contributions, from: "soon" } })?.contributions, undefined);
  // What an older backend says to both requests.
  assert.equal(readProfile({ login: "octocat", installations: [], hasAnthropicKey: false }), null);
  assert.equal(readProfile(null), null);
});

test("a streak goes on while today is still empty, and ends after a whole day off", () => {
  assert.deepEqual(streaksOf([1, 1, 1, 0, 2, 3]), { current: 2, longest: 3, active: 5 });
  assert.deepEqual(streaksOf([1, 0, 2, 3, 0]), { current: 2, longest: 2, active: 3 });
  assert.deepEqual(streaksOf([1, 0, 0]), { current: 0, longest: 1, active: 1 });
  assert.deepEqual(streaksOf([]), { current: 0, longest: 0, active: 0 });
});

test("the squares start on the right weekday, under the right months", () => {
  assert.equal(offsetOf("2026-01-04"), 0);
  assert.equal(offsetOf("2026-01-07"), 3);
  assert.equal(dayName("2026-01-31", 1), "1 Feb");
  const months = (from: string, days: number) => monthsOf({ from, counts: Array(days).fill(0) });
  assert.deepEqual(months("2026-01-04", 60), [{ week: 0, label: "Jan" }, { week: 4, label: "Feb" }, { week: 8, label: "Mar" }]);
  assert.deepEqual(months("2025-12-21", 20), [{ week: 1, label: "Jan" }], "December would touch January");
});

test("numbers are short enough to read", () => {
  assert.deepEqual([0, 999, 1000, 25865, 99_960, 148_029, 999_700, 2_500_000].map(short), ["0", "999", "1k", "25.9k", "100k", "148k", "1M", "2.5M"]);
  assert.deepEqual([7, 1407, 1234567].map(withCommas), ["7", "1,407", "1,234,567"]);
});

test("a screen reader hears the year in a few sentences", () => {
  assert.equal(spokenYear(contributions), "1,407 public contributions in the last year, on 2 days. Current streak: 2 days. Longest streak: 2 days. The busiest day was 5 Jan, with 2.");
  assert.equal(spokenYear({ ...contributions, counts: [0, 0, 0] }), "No contributions in the last year.");
});

test("what is shared says only what is known", () => {
  assert.equal(shareText(profile), "Mona Lisa (@octocat) on GitHub\nIn the last year: 1,407 public contributions, 8 pull requests merged, 1 review given.\nMerged into hubot/a, hubot/b, hubot/c and others.\nhttps://github.com/octocat");
  assert.equal(shareText({ login: "octocat", isYou: true, pinnedByStars: true, pinned: [], recent: [] }), "@octocat on GitHub\nhttps://github.com/octocat");
});

test("bots, teams and deleted accounts have no profile, and no name changes an address", () => {
  for (const no of ["dependabot[bot]", "Core team", "ghost", "", "a/b", "-a"]) assert.equal(isPerson(no), false, no);
  assert.ok(isPerson("octocat") && isPerson("octo_corp"));
  assert.equal(mergedUrl({ owner: "hubot", repo: "a?b" }, "octocat"), "https://github.com/hubot/a%3Fb/pulls?q=is%3Apr%20is%3Amerged%20author%3Aoctocat");
});
