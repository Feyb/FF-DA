import { InjectionToken, type Provider, type Signal, type Type } from "@angular/core";
import type { CurrentDraft } from "../../core/services/draft-history/draft-history.util";
import type { DraftPlayerRow, SleeperDraft } from "../../core/models";
import type { LikelyPicks } from "./utils/likely-picks.util";

/** What likely picks, player details and manager profiles show. Each page brings its own draft. */
export interface DraftCardsSource {
  readonly enrichedRows: Signal<DraftPlayerRow[]>;
  readonly selectedDraft: Signal<Pick<SleeperDraft, "settings"> | null>;
  readonly currentDraft: Signal<CurrentDraft>;
  readonly userNextPickNumber: Signal<number | null>;
  readonly likelyPicks: Signal<LikelyPicks[]>;

  readonly managerIdByRoster: Signal<ReadonlyMap<number, string>>;
  readonly rosterDisplayNames: Signal<Record<string, string>>;
  readonly rosterAvatarIds: Signal<Record<string, string | null>>;

  readonly needMultiplierByPlayer: Signal<ReadonlyMap<string, number>>;
  readonly mcConfidenceByPlayer: Signal<ReadonlyMap<string, number>>;
  readonly selectedDetailPlayerId: Signal<string | null>;
  selectDetailPlayer(playerId: string | null): void;
}

export const DRAFT_CARDS_SOURCE = new InjectionToken<DraftCardsSource>("DRAFT_CARDS_SOURCE");

/** Angular does not check the type behind `useExisting`, this parameter does. */
export const provideDraftCards = (store: Type<DraftCardsSource>): Provider => ({
  provide: DRAFT_CARDS_SOURCE,
  useExisting: store,
});
