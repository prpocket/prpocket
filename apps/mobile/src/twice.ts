/** Wraps an action so that the same thing twice in a row, as a double tap does, happens once. */
export function once<T>(act: (value: T) => void, now: () => number = Date.now, gap = 700): (value: T) => void {
  let last = "";
  let at = -Infinity;
  return (value) => {
    const key = JSON.stringify(value);
    const time = now();
    if (key === last && time - at < gap) return;
    last = key;
    at = time;
    act(value);
  };
}
