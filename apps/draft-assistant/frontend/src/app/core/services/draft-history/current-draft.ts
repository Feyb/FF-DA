import { computed, inject, type Signal } from "@angular/core";
import { DraftHistoryStore } from "./draft-history.store";
import type { CurrentDraft } from "./draft-history.util";

/** What earlier drafts are weighted against. */
export function injectCurrentDraft(
  format: () => Pick<CurrentDraft, "mode" | "superflex">,
): Signal<CurrentDraft> {
  const history = inject(DraftHistoryStore);
  return computed(
    () => {
      const { mode, superflex } = format();
      return { mode, superflex, ownLeagueIds: history.ownLeagueIds(), now: Date.now() };
    },
    // Each poll of a live draft brings a new draft object.
    {
      equal: (a, b) =>
        a.mode === b.mode && a.superflex === b.superflex && a.ownLeagueIds === b.ownLeagueIds,
    },
  );
}
