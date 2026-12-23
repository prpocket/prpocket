import { type Href, router } from "expo-router";

import { once } from "./twice";

/** Opens a page. A double tap opens it once. */
export const go = once((to: Href) => router.push(to));
