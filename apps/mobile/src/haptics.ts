// Small touches the user feels. A phone that can't, or has them turned off, does nothing.
import * as Haptics from "expo-haptics";

const quietly = (work: Promise<void>) => void work.catch(() => undefined);

/** Another choice out of a few. */
export const feelChoice = () => quietly(Haptics.selectionAsync());

/** Something the user confirmed has happened, such as a push or a review. */
export const feelDone = () => quietly(Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
