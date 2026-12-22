const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page a tapped notification opens. Ids are checked, so nothing else can be opened. */
export function pathOf(data: unknown): `/pr/${string}` | `/run/${string}` | null {
  const { prId, runId } = (typeof data === "object" && data !== null ? data : {}) as { prId?: unknown; runId?: unknown };
  if (typeof runId === "string" && UUID.test(runId)) return `/run/${runId}`;
  if (typeof prId === "string" && UUID.test(prId)) return `/pr/${prId}`;
  return null;
}
