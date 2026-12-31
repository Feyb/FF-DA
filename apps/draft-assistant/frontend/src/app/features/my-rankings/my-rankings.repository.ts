import { inject, Injectable, signal } from "@angular/core";
import { StorageService } from "../../core/services/storage.service";
import {
  boardId,
  buildMyRankingContext,
  DEFAULT_MY_RANK_WEIGHT_PCT,
  MyRankingBoard,
  MyRankingBoardKey,
  MyRankingContext,
  validateBoard,
} from "./my-rankings.util";

export const MY_RANKINGS_BOARD_KEY_PREFIX = "ffda.myRankings.board.";
export const MY_RANKINGS_DRAFT_SETTINGS_KEY = "ffda.myRankings.draftSettings";

export interface MyRankingsDraftSettings {
  useInDraft: boolean;
  weightPct: number;
}

const DEFAULT_DRAFT_SETTINGS: MyRankingsDraftSettings = {
  useInDraft: false,
  weightPct: DEFAULT_MY_RANK_WEIGHT_PCT,
};

/** `revision` changes with every board write, so that computeds that read boards run again. */
@Injectable({ providedIn: "root" })
export class MyRankingsRepository {
  private readonly storage = inject(StorageService);
  private readonly _revision = signal(0);
  readonly revision = this._revision.asReadonly();
  private readonly _draftSettings = signal<MyRankingsDraftSettings>(this.readDraftSettings());
  readonly draftSettings = this._draftSettings.asReadonly();

  loadBoard(key: MyRankingBoardKey): MyRankingBoard | null {
    const raw = this.storage.getItem<unknown>(MY_RANKINGS_BOARD_KEY_PREFIX + boardId(key));
    if (raw === null) return null;
    const result = validateBoard(raw);
    if (!result.ok) return null;
    // A stored board always belongs to its slot, whatever the payload says.
    return { ...result.board, mode: key.mode, superflex: key.superflex };
  }

  contextFor(key: MyRankingBoardKey): MyRankingContext | null {
    const settings = this._draftSettings();
    if (!settings.useInDraft) return null;
    this._revision();
    const board = this.loadBoard(key);
    return board && board.entries.length > 0
      ? buildMyRankingContext(board, settings.weightPct)
      : null;
  }

  saveBoard(board: MyRankingBoard): void {
    this.storage.setItem(MY_RANKINGS_BOARD_KEY_PREFIX + boardId(board), board);
    this._revision.update((r) => r + 1);
  }

  deleteBoard(key: MyRankingBoardKey): void {
    this.storage.removeItem(MY_RANKINGS_BOARD_KEY_PREFIX + boardId(key));
    this._revision.update((r) => r + 1);
  }

  setDraftSettings(patch: Partial<MyRankingsDraftSettings>): void {
    const next = { ...this._draftSettings(), ...patch };
    next.weightPct = Math.max(0, Math.min(100, Math.round(next.weightPct)));
    this._draftSettings.set(next);
    this.storage.setItem(MY_RANKINGS_DRAFT_SETTINGS_KEY, next);
  }

  private readDraftSettings(): MyRankingsDraftSettings {
    const raw = this.storage.getItem<Partial<MyRankingsDraftSettings>>(
      MY_RANKINGS_DRAFT_SETTINGS_KEY,
    );
    if (!raw || typeof raw !== "object") return { ...DEFAULT_DRAFT_SETTINGS };
    const weight = Number(raw.weightPct);
    return {
      useInDraft: raw.useInDraft === true,
      weightPct: Number.isFinite(weight)
        ? Math.max(0, Math.min(100, weight))
        : DEFAULT_MY_RANK_WEIGHT_PCT,
    };
  }
}
