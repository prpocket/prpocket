// Takes pictures and a video from the photo library, and makes small JPEGs of them on the phone.
import * as Crypto from "expo-crypto";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { launchImageLibraryAsync } from "expo-image-picker";
import { createVideoPlayer, type VideoPlayer } from "expo-video";
import { Platform } from "react-native";

import { fittingIn, frameTimes, MAX_DATA, MAX_SIDE, type Reference, roomFor } from "./references";

/** A browser can't take moments out of a video. */
export const TAKES_VIDEO = Platform.OS !== "web";

const LIMIT = { maxWidth: MAX_SIDE, maxHeight: MAX_SIDE };
const LOAD_LIMIT_MS = 15_000;

/** Drawn anew, so where and when it was taken doesn't go along. */
async function shrink(source: Parameters<typeof ImageManipulator.manipulate>[0]): Promise<{ uri: string; data: string }> {
  const context = ImageManipulator.manipulate(source, LIMIT);
  const image = await context.renderAsync();
  try {
    for (const compress of [0.75, 0.5, 0.3]) {
      const { uri, base64 } = await image.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
      const data = base64?.replace(/^data:[^,]*,/, "").replace(/\s/g, "");
      if (data && data.length <= MAX_DATA) return { uri, data };
    }
  } finally {
    image.release();
    context.release();
  }
  throw new Error("too large");
}

function loaded(player: VideoPlayer): Promise<void> {
  if (player.status === "readyToPlay") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const end = (error?: Error) => {
      clearTimeout(timer);
      listener.remove();
      if (error) reject(error);
      else resolve();
    };
    const timer = setTimeout(() => end(new Error("the video took too long")), LOAD_LIMIT_MS);
    const listener = player.addListener("statusChange", ({ status, error }) => {
      if (status === "readyToPlay") end();
      else if (status === "error") end(new Error(error?.message ?? "the video could not be read"));
    });
  });
}

/** The video itself stays on the phone. */
async function framesOf(uri: string): Promise<{ uri: string; data: string }[]> {
  const player = createVideoPlayer(uri);
  try {
    await loaded(player);
    const frames = await player.generateThumbnailsAsync(frameTimes(player.duration), LIMIT);
    const made = [];
    for (const frame of frames) made.push(await shrink(frame));
    if (made.length === 0) throw new Error("no moments");
    return made;
  } finally {
    player.release();
  }
}

/** Null when the user picked nothing. `problem` says what could not be added. */
export async function pickReferences(items: readonly Reference[]): Promise<{ added: Reference[]; problem: string | null } | null> {
  const room = roomFor(items);
  const video = room.video && TAKES_VIDEO;
  const result = await launchImageLibraryAsync({
    mediaTypes: [...(room.pictures > 0 ? ["images" as const] : []), ...(video ? ["videos" as const] : [])],
    allowsMultipleSelection: true,
    orderedSelection: true,
    selectionLimit: room.pictures + (video ? 1 : 0),
  });
  if (result.canceled) return null;
  const picked = fittingIn(result.assets, { ...room, video });
  const added: Reference[] = [];
  let failed = false;
  // One after the other: a phone can run out of memory with several large photos at once.
  for (const asset of [...picked.pictures, ...(picked.video ? [picked.video] : [])]) {
    const kind = asset === picked.video ? "video" : "picture";
    try {
      const made = kind === "video" ? await framesOf(asset.uri) : [await shrink(asset.uri)];
      added.push({ key: Crypto.randomUUID(), kind, uri: made[0].uri, files: made.map((m) => m.data) });
    } catch (e) {
      console.warn("could not read what was picked:", e instanceof Error ? e.message : e);
      failed = true;
    }
  }
  const problem = failed ? "Something you picked could not be read. Take a screenshot of it and add that." : picked.left ? "Up to 6 pictures and one video go along. The rest was left out." : null;
  return { added, problem };
}
