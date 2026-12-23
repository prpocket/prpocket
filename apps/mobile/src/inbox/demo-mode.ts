// Whether the app shows the demo. Kept apart from the demo's data, so that anything can ask.
let on = false;

export const inDemo = (): boolean => on;
export const setDemo = (next: boolean): void => void (on = next);

/** The user id the app works with meanwhile. No real one looks like this. */
export const DEMO_USER = "demo";
