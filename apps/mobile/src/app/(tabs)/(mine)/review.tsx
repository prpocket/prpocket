import { router, Stack, useFocusEffect } from "expo-router";
import { useCallback } from "react";

import { ListScreen } from "../../../inbox/ListScreen";
import { useMode } from "../../../mode";
import { MODES } from "../../../modes";
import { BigTitle } from "../../../page";

/** The list of the other mode, for a link that leads to it while the user is contributing. */
export default function ToReviewScreen() {
  const mode = useMode();
  useFocusEffect(
    useCallback(() => {
      // Then the page below this one is the same list.
      if (mode === "maintaining") router.dismissTo("/");
    }, [mode]),
  );
  return (
    <BigTitle value="">
      <Stack.Screen options={{ title: MODES.maintaining.list }} />
      <ListScreen role="reviewer" />
    </BigTitle>
  );
}
