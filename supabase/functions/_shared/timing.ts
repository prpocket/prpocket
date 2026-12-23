// How long an answer took, for the `Server-Timing` header. Says nothing about what was asked.
const known = new WeakMap<Request, number>();
let started = false;

/** From here on the server knew who was asking. */
export const knewWho = (request: Request, now = performance.now()): void => void known.set(request, now);

/** The answer with its times on it, in milliseconds. `start` is there when the server had to start for it. */
export function timed(request: Request, response: Response, from: number, now = performance.now()): Response {
  const user = known.get(request);
  const dur = (name: string, ms: number) => `${name};dur=${Math.max(0, Math.round(ms))}`;
  const times = [started ? null : dur("start", from), user === undefined ? null : dur("user", user - from), dur("total", now - from)];
  started = true;
  // A redirect's own headers can't be changed.
  const headers = new Headers(response.headers);
  headers.set("Server-Timing", times.filter(Boolean).join(", "));
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
