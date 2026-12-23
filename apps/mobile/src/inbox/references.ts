// Pictures and a video that go along with a task: how many fit, and what the user must know.
import type { Agent } from "../agents.ts";
import type { SetupReport } from "./types.ts";

export const MAX_PICTURES = 6;
/** A video goes along as this many pictures at most. */
export const MAX_FRAMES = 8;
/** The longer side, in pixels. Small text in a screenshot stays readable. */
export const MAX_SIDE = 1600;
/** As the backend takes it: a megabyte as base64. */
export const MAX_DATA = 1_400_000;

/** One thing the user added. */
export interface Reference {
  key: string;
  kind: "picture" | "video";
  /** What the strip shows. */
  uri: string;
  /** JPEGs as base64. A video has several, in order. */
  files: string[];
}

/** What still fits. */
export const roomFor = (items: readonly Reference[]): { pictures: number; video: boolean } => ({
  pictures: MAX_PICTURES - items.filter((i) => i.kind === "picture").length,
  video: !items.some((i) => i.kind === "video"),
});

/** Of what was picked: the part there is room for, and whether something stays behind. */
export function fittingIn<T extends { type?: string | null }>(picked: readonly T[], room: { pictures: number; video: boolean }): { pictures: T[]; video: T | null; left: boolean } {
  const isVideo = (one: T) => one.type === "video" || one.type === "pairedVideo";
  const pictures = picked.filter((one) => !isVideo(one)).slice(0, room.pictures);
  const video = (room.video && picked.find(isVideo)) || null;
  return { pictures, video, left: pictures.length + (video ? 1 : 0) < picked.length };
}

/** The moments to take from a video, in seconds: one for each second of a short one, spread evenly over a long one. */
export function frameTimes(seconds: number): number[] {
  if (!(seconds > 0) || !Number.isFinite(seconds)) return [0];
  const count = Math.min(MAX_FRAMES, Math.max(1, Math.round(seconds)));
  return Array.from({ length: count }, (_, i) => ((i + 0.5) * seconds) / count);
}

/** The first workflow version that can fetch them. */
const TAKES_REFERENCES = 9;

/** Why they can't go along: the workflow is too old, or it is someone else's pull request. */
export function blockedBy({ readOnly, setup }: { readOnly?: boolean; setup?: SetupReport }): "others" | "workflow" | null {
  if (readOnly) return "others";
  return setup?.ready && (setup.version ?? 0) < TAKES_REFERENCES ? "workflow" : null;
}

/** Said before anything is uploaded. */
export const uploadNote = ({ id, name, maker }: Agent): string =>
  `When you send this, the pictures go to PRPocket's server for this run only, and from there to ${maker}. What ${name} writes about them can be public.${id === "gemini" ? " With a free key, Google may use them to improve its products." : ""}`;
