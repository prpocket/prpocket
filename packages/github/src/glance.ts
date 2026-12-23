// A quick look at many pull requests in one request: enough to tell whether the slower
// reads of a pull request would find anything new.

/** What one pull request looks like from afar. */
export interface Glance {
  headSha: string;
  /** Null while GitHub is still working it out. */
  conflict: boolean | null;
  /** The same text means that no check has moved. How many are in each state, not which. */
  checks: string;
}

const COUNTS = "state contexts { checkRunCountsByState { state count } statusContextCountsByState { state count } }";

/** Under p0, p1 and so on, for $o0, $r0, $n0 and so on. */
export function glanceQuery(many: number): string {
  const each = Array.from({ length: many }, (_, i) => i);
  return `query(${each.map((i) => `$o${i}: String!, $r${i}: String!, $n${i}: Int!`).join(", ")}) {
${each.map((i) => `  p${i}: repository(owner: $o${i}, name: $r${i}) { pullRequest(number: $n${i}) { ...look } }`).join("\n")}
}
fragment look on PullRequest { state mergeable headRefOid commits(last: 1) { nodes { commit { oid statusCheckRollup { ${COUNTS} } } } } }`;
}

type Raw = Record<string, any>;

/** From one `repository`. Null when it is not open anymore, or when GitHub's answer doesn't add up. */
export function toGlance(repository: Raw | null | undefined): Glance | null {
  const pr = repository?.pullRequest as Raw | null | undefined;
  const commit = pr?.commits?.nodes?.[0]?.commit as Raw | undefined;
  if (pr?.state !== "OPEN" || typeof pr.headRefOid !== "string" || commit?.oid !== pr.headRefOid) return null;
  const rollup = commit!.statusCheckRollup as Raw | null;
  const counts = (list: unknown) => ((list ?? []) as Raw[]).filter((c) => c.count > 0).map((c) => `${c.state}:${c.count}`).sort().join(",");
  return {
    headSha: pr.headRefOid,
    conflict: pr.mergeable === "CONFLICTING" ? true : pr.mergeable === "MERGEABLE" ? false : null,
    checks: rollup ? `${rollup.state}|${counts(rollup.contexts?.checkRunCountsByState)}|${counts(rollup.contexts?.statusContextCountsByState)}` : "",
  };
}
