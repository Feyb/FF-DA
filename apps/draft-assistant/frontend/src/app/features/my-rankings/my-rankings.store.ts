import { computed, inject } from "@angular/core";
import { patchState, signalStore, withComputed, withMethods, withState } from "@ngrx/signals";
import type { DraftPlayerRow } from "../../core/models";
import { ConsensusAggregatorService } from "../../core/services/consensus-aggregator.service";
import { PlayerNormalizationService } from "../../core/services/player-normalization.service";
import { StorageService } from "../../core/services/storage.service";
import { AppStore } from "../../core/state/app.store";
import { toErrorMessage } from "../../core/utils/error.util";
import { togglePositionFilter } from "../../core/utils/position-filter.util";
import { SOURCE_WEIGHTS, type DraftMode } from "../draft/config/mode-weights";
import { buildConsensusInputs } from "../draft/utils/wcs-pipeline.util";
import { MyRankingsRepository } from "./my-rankings.repository";
import {
  assignTiers,
  consensusOrder,
  createBoard,
  isDraftModeValue,
  mergeNewPlayers,
  moveInView,
  moveStep,
  moveToRank,
  MyRankingBoard,
  MyRankingBoardKey,
  MyRankingEntry,
  toggleTierBreak,
  updateEntry,
} from "./my-rankings.util";

/** Draft page's persisted mode — the default board follows it (REQ-MR-02). */
const DRAFT_MODE_STORAGE_KEY = "draftAssistant.draftMode";

export type MyRankingsPosition = "QB" | "RB" | "WR" | "TE";

/** One row of the (filtered) view. */
export interface MyRankingViewRow {
  entry: MyRankingEntry;
  /** 0-based index in the full board. */
  index: number;
  rank: number;
  tier: number;
  /** True when this row is the first visible row of its tier. */
  tierStart: boolean;
  /** True when a tier break sits directly above this row in the full list. */
  hasBreakAbove: boolean;
}

interface MyRankingsState {
  mode: DraftMode;
  superflex: boolean;
  board: MyRankingBoard | null;
  rows: DraftPlayerRow[];
  rowsKey: string | null;
  loading: boolean;
  error: string | null;
  positions: MyRankingsPosition[];
  search: string;
  /** Players merged into the board on the last load (shown once as a hint). */
  lastMergeCount: number;
}

const ALL_POSITIONS: MyRankingsPosition[] = ["QB", "RB", "WR", "TE"];

function rowsKeyFor(key: MyRankingBoardKey, season: number): string {
  return `${season}-${key.superflex ? "sf" : "1qb"}-${key.mode === "rookie" ? "rookie" : "vet"}`;
}

export const MyRankingsStore = signalStore(
  withState<MyRankingsState>({
    mode: "startup",
    superflex: false,
    board: null,
    rows: [],
    rowsKey: null,
    loading: false,
    error: null,
    positions: [...ALL_POSITIONS],
    search: "",
    lastMergeCount: 0,
  }),
  withComputed((store, aggregator = inject(ConsensusAggregatorService)) => {
    /** Consensus order of the loaded rows — the Draft page's BaseValue (REQ-MR-03). */
    const consensusRows = computed((): DraftPlayerRow[] => {
      const rows = store.rows();
      if (rows.length === 0) return [];
      const mode = store.mode();
      const consensus = aggregator.aggregate(buildConsensusInputs(rows), {
        weights: SOURCE_WEIGHTS[mode],
      });
      return consensusOrder(rows, consensus, mode);
    });

    const boardKey = computed(
      (): MyRankingBoardKey => ({ mode: store.mode(), superflex: store.superflex() }),
    );

    const viewRows = computed((): MyRankingViewRow[] => {
      const board = store.board();
      if (!board) return [];
      const tiers = assignTiers(board.entries.length, board.tierBreaks);
      const breaks = new Set(board.tierBreaks);
      const positions = new Set<string>(store.positions());
      const allPositions = positions.size === ALL_POSITIONS.length;
      const q = store.search().trim().toLowerCase();
      const out: MyRankingViewRow[] = [];
      let prevTier: number | null = null;
      board.entries.forEach((entry, index) => {
        if (!allPositions && !positions.has(entry.position)) return;
        if (q && !entry.name.toLowerCase().includes(q)) return;
        const tier = tiers[index];
        out.push({
          entry,
          index,
          rank: index + 1,
          tier,
          tierStart: tier !== prevTier,
          hasBreakAbove: breaks.has(index),
        });
        prevTier = tier;
      });
      return out;
    });

    return {
      consensusRows,
      boardKey,
      viewRows,
      visibleIds: computed(() => viewRows().map((r) => r.entry.playerId)),
      tierCount: computed(() => {
        const board = store.board();
        return board && board.entries.length > 0 ? board.tierBreaks.length + 1 : 0;
      }),
      avoidCount: computed(() => store.board()?.entries.filter((e) => e.avoid).length ?? 0),
      isFiltered: computed(
        () => store.positions().length !== ALL_POSITIONS.length || store.search().trim() !== "",
      ),
    };
  }),
  withMethods(
    (
      store,
      repo = inject(MyRankingsRepository),
      playerNorm = inject(PlayerNormalizationService),
      appStore = inject(AppStore),
      storage = inject(StorageService),
    ) => {
      const save = (board: MyRankingBoard): void => {
        const next = { ...board, updatedAt: Date.now() };
        repo.saveBoard(next);
        patchState(store, { board: next });
      };
      const edit = (fn: (b: MyRankingBoard) => MyRankingBoard): void => {
        const board = store.board();
        if (!board) return;
        const next = fn(board);
        if (next !== board) save(next);
      };

      /** Merge consensus players missing from the stored board (REQ-MR-04). */
      const mergeIfNeeded = (): void => {
        const board = store.board();
        const consensus = store.consensusRows();
        if (!board || consensus.length === 0) return;
        const { board: merged, added } = mergeNewPlayers(board, consensus);
        if (added > 0) save(merged);
        else patchState(store, { board: merged });
        patchState(store, { lastMergeCount: added });
      };

      const season = (): number => {
        const s = Number(appStore.selectedLeague()?.season);
        return Number.isFinite(s) && s > 0 ? s : new Date().getFullYear();
      };

      const loadRows = async (): Promise<void> => {
        const key = store.boardKey();
        const rowsKey = rowsKeyFor(key, season());
        if (store.rowsKey() === rowsKey && store.rows().length > 0) {
          mergeIfNeeded();
          return;
        }
        patchState(store, { loading: true, error: null });
        try {
          const rows = await playerNorm.buildPlayerRows({
            format: { isSuperflex: key.superflex, isRookie: key.mode === "rookie" },
            season: season(),
          });
          // Ignore a stale response when the board changed meanwhile.
          if (rowsKeyFor(store.boardKey(), season()) !== rowsKey) return;
          patchState(store, { rows, rowsKey, loading: false });
          mergeIfNeeded();
        } catch (err) {
          patchState(store, {
            loading: false,
            error: toErrorMessage(err, "Could not load rankings."),
          });
        }
      };

      return {
        /** Default board: Draft page's mode (else league type) × league format (REQ-MR-02). */
        initFromLeague(): void {
          const league = appStore.selectedLeague();
          const savedMode = storage.getRawItem(DRAFT_MODE_STORAGE_KEY);
          const leagueType = Number(league?.settings?.["type"] ?? 0);
          const mode: DraftMode = isDraftModeValue(savedMode)
            ? savedMode
            : leagueType === 1 || leagueType === 2
              ? "startup"
              : "redraft";
          const superflex = (league?.roster_positions ?? []).includes("SUPER_FLEX");
          this.selectBoard({ mode, superflex });
        },
        selectBoard(key: MyRankingBoardKey): void {
          patchState(store, {
            mode: key.mode,
            superflex: key.superflex,
            board: repo.loadBoard(key),
            lastMergeCount: 0,
          });
          void loadRows();
        },
        retry(): void {
          patchState(store, { rowsKey: null });
          void loadRows();
        },
        /** Seed (or reset) the board from consensus (REQ-MR-03). */
        startFromConsensus(): void {
          const consensus = store.consensusRows();
          if (consensus.length === 0) return;
          save(createBoard(store.boardKey(), consensus));
          patchState(store, { lastMergeCount: 0 });
        },
        deleteBoard(): void {
          repo.deleteBoard(store.boardKey());
          patchState(store, { board: null });
        },
        dropInView(fromVisible: number, toVisible: number): void {
          edit((b) => moveInView(b, store.visibleIds(), fromVisible, toVisible));
        },
        moveUp(playerId: string): void {
          edit((b) => moveStep(b, playerId, -1, store.visibleIds()));
        },
        moveDown(playerId: string): void {
          edit((b) => moveStep(b, playerId, 1, store.visibleIds()));
        },
        moveToRank(playerId: string, rank: number): void {
          edit((b) => moveToRank(b, playerId, rank));
        },
        toggleTierBreak(index: number): void {
          edit((b) => toggleTierBreak(b, index));
        },
        setNote(playerId: string, note: string): void {
          edit((b) => updateEntry(b, playerId, { note }));
        },
        toggleAvoid(playerId: string): void {
          edit((b) => {
            const current = b.entries.find((e) => e.playerId === playerId)?.avoid ?? false;
            return updateEntry(b, playerId, { avoid: !current });
          });
        },
        /** Store an imported board in its own slot and switch to it (REQ-MR-10). */
        importBoard(board: MyRankingBoard): void {
          repo.saveBoard({ ...board, updatedAt: Date.now() });
          this.selectBoard({ mode: board.mode, superflex: board.superflex });
        },
        hasStoredBoard(key: MyRankingBoardKey): boolean {
          return repo.loadBoard(key) !== null;
        },
        togglePosition(pos: MyRankingsPosition): void {
          patchState(store, { positions: togglePositionFilter(store.positions(), pos) });
        },
        showAllPositions(): void {
          patchState(store, { positions: [...ALL_POSITIONS] });
        },
        setSearch(search: string): void {
          patchState(store, { search });
        },
      };
    },
  ),
);
