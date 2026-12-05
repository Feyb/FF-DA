/**
 * My Rankings & Tiers — pure helpers (REQ-MR-*).
 *
 * A ranking board is the user's own ordered cheat sheet for one draft mode ×
 * format. Tiers are stored as `tierBreaks`: sorted entry indices where a new
 * tier starts (index 0 never appears; tier 1 always starts at the top).
 *
 * Editing treats tier dividers like items in the list: moving a player never
 * changes another player's tier — the moved player joins the tier of the
 * player whose place it takes, and a tier that becomes empty disappears.
 */
import type { DraftPlayerRow } from "../../core/models";
import type { ConsensusOutput } from "../../core/services/consensus-aggregator.service";
import { rankToValue } from "../../core/services/consensus-aggregator.service";
import { BOARD_TIER_POOL_LIMIT, type BoardTierInfo } from "../draft/board-tier.util";
import type { DraftMode } from "../draft/config/mode-weights";

export const MY_RANKINGS_SCHEMA_VERSION = 1;
/** Max players seeded from consensus (rookie boards are naturally smaller). */
export const MY_RANKINGS_MAX_PLAYERS = 400;
export const MY_RANKINGS_POSITIONS = ["QB", "RB", "WR", "TE"] as const;
export const MY_RANKINGS_MODES: readonly DraftMode[] = ["startup", "rookie", "redraft"];
/** Default share of "My Rank" in the Draft page BaseValue (REQ-MR-12). */
export const DEFAULT_MY_RANK_WEIGHT_PCT = 50;
/** WCS multiplier for players flagged "avoid" (REQ-MR-14). */
export const AVOID_WCS_FACTOR = 0.85;
/** Max note length (keeps localStorage small). */
export const MY_RANKING_NOTE_MAX = 200;

export interface MyRankingEntry {
  playerId: string;
  /** Snapshot for display/export when the player is no longer in the data. */
  name: string;
  position: string;
  team: string | null;
  note?: string;
  avoid?: boolean;
}

export interface MyRankingBoard {
  version: typeof MY_RANKINGS_SCHEMA_VERSION;
  mode: DraftMode;
  superflex: boolean;
  entries: MyRankingEntry[];
  /** Sorted, unique entry indices (1 … n−1) where a new tier starts. */
  tierBreaks: number[];
  updatedAt: number;
}

export interface MyRankingBoardKey {
  mode: DraftMode;
  superflex: boolean;
}

export function boardId(key: MyRankingBoardKey): string {
  return `${key.mode}-${key.superflex ? "sf" : "1qb"}`;
}

export function boardLabel(key: MyRankingBoardKey): string {
  const mode = key.mode.charAt(0).toUpperCase() + key.mode.slice(1);
  return `${mode} · ${key.superflex ? "Superflex" : "1QB"}`;
}

export function isDraftModeValue(value: unknown): value is DraftMode {
  return MY_RANKINGS_MODES.includes(value as DraftMode);
}

// ─── Tiers ────────────────────────────────────────────────────────────────

/** Sorted, unique, integer breaks inside 1 … n−1. */
export function normalizeTierBreaks(breaks: readonly number[], n: number): number[] {
  return [...new Set(breaks.filter((b) => Number.isInteger(b) && b > 0 && b < n))].sort(
    (a, b) => a - b,
  );
}

/** Tier (1-based) of every entry index. */
export function assignTiers(n: number, tierBreaks: readonly number[]): number[] {
  const breaks = new Set(tierBreaks);
  const out: number[] = [];
  let tier = 1;
  for (let i = 0; i < n; i++) {
    if (i > 0 && breaks.has(i)) tier++;
    out.push(tier);
  }
  return out;
}

/** Insert or remove the tier divider directly above entry `index`. */
export function toggleTierBreak(board: MyRankingBoard, index: number): MyRankingBoard {
  const n = board.entries.length;
  if (index <= 0 || index >= n) return board;
  const has = board.tierBreaks.includes(index);
  const next = has ? board.tierBreaks.filter((b) => b !== index) : [...board.tierBreaks, index];
  return { ...board, tierBreaks: normalizeTierBreaks(next, n) };
}

// ─── Sequence model (players + dividers) ──────────────────────────────────

type SeqItem = { kind: "player"; entry: MyRankingEntry } | { kind: "divider" };

function toSequence(entries: readonly MyRankingEntry[], tierBreaks: readonly number[]): SeqItem[] {
  const breaks = new Set(tierBreaks);
  const seq: SeqItem[] = [];
  entries.forEach((entry, i) => {
    if (i > 0 && breaks.has(i)) seq.push({ kind: "divider" });
    seq.push({ kind: "player", entry });
  });
  return seq;
}

function fromSequence(seq: readonly SeqItem[]): {
  entries: MyRankingEntry[];
  tierBreaks: number[];
} {
  const entries: MyRankingEntry[] = [];
  const tierBreaks: number[] = [];
  let pendingDivider = false;
  for (const item of seq) {
    if (item.kind === "divider") {
      pendingDivider = true;
      continue;
    }
    if (pendingDivider && entries.length > 0) tierBreaks.push(entries.length);
    pendingDivider = false;
    entries.push(item.entry);
  }
  return { entries, tierBreaks };
}

function seqIndexOf(seq: readonly SeqItem[], playerId: string): number {
  return seq.findIndex((s) => s.kind === "player" && s.entry.playerId === playerId);
}

// ─── Reordering ───────────────────────────────────────────────────────────

/**
 * Move `playerId` into the place of `targetId` (REQ-MR-05). Moving down puts it
 * directly after the target, moving up directly before it; either way it joins
 * the target's tier and no other player changes tier. Works the same in a
 * filtered view: the target is the visible neighbour at the drop position.
 */
export function moveRelativeTo(
  board: MyRankingBoard,
  playerId: string,
  targetId: string,
): MyRankingBoard {
  if (playerId === targetId) return board;
  const from = board.entries.findIndex((e) => e.playerId === playerId);
  const to = board.entries.findIndex((e) => e.playerId === targetId);
  if (from < 0 || to < 0) return board;
  const seq = toSequence(board.entries, board.tierBreaks);
  const [moved] = seq.splice(seqIndexOf(seq, playerId), 1);
  const targetSeq = seqIndexOf(seq, targetId);
  seq.splice(from < to ? targetSeq + 1 : targetSeq, 0, moved);
  return { ...board, ...fromSequence(seq) };
}

/** Move to overall rank `rank` (1-based, clamped) — REQ-MR-06. */
export function moveToRank(board: MyRankingBoard, playerId: string, rank: number): MyRankingBoard {
  const n = board.entries.length;
  if (n === 0 || !Number.isFinite(rank)) return board;
  const index = Math.max(0, Math.min(n - 1, Math.round(rank) - 1));
  return moveRelativeTo(board, playerId, board.entries[index].playerId);
}

/**
 * Move one step up/down among the visible ids (filtered view) — REQ-MR-06.
 * `visibleIds` must be in board order.
 */
export function moveStep(
  board: MyRankingBoard,
  playerId: string,
  direction: -1 | 1,
  visibleIds: readonly string[],
): MyRankingBoard {
  const i = visibleIds.indexOf(playerId);
  const target = visibleIds[i + direction];
  if (i < 0 || target === undefined) return board;
  return moveRelativeTo(board, playerId, target);
}

/** Drag-drop in a (possibly filtered) view: indices are positions in `visibleIds`. */
export function moveInView(
  board: MyRankingBoard,
  visibleIds: readonly string[],
  fromVisible: number,
  toVisible: number,
): MyRankingBoard {
  const playerId = visibleIds[fromVisible];
  const targetId = visibleIds[toVisible];
  if (playerId === undefined || targetId === undefined) return board;
  return moveRelativeTo(board, playerId, targetId);
}

// ─── Entry edits ──────────────────────────────────────────────────────────

export function updateEntry(
  board: MyRankingBoard,
  playerId: string,
  patch: Partial<Pick<MyRankingEntry, "note" | "avoid">>,
): MyRankingBoard {
  return {
    ...board,
    entries: board.entries.map((e) => {
      if (e.playerId !== playerId) return e;
      const next: MyRankingEntry = { ...e, ...patch };
      if (!next.note?.trim()) delete next.note;
      else next.note = next.note.trim().slice(0, MY_RANKING_NOTE_MAX);
      if (!next.avoid) delete next.avoid;
      return next;
    }),
  };
}

// ─── Consensus seeding / merge ────────────────────────────────────────────

export function entryFromRow(
  row: Pick<DraftPlayerRow, "playerId" | "fullName" | "position" | "team">,
): MyRankingEntry {
  return { playerId: row.playerId, name: row.fullName, position: row.position, team: row.team };
}

/**
 * Consensus order for a board (REQ-MR-03): BaseValue desc (the Draft page's
 * consensus, same weights), ties by Sleeper rank; QB/RB/WR/TE only, rookies
 * only for rookie boards, capped at MY_RANKINGS_MAX_PLAYERS.
 */
export function consensusOrder(
  rows: readonly DraftPlayerRow[],
  consensus: ReadonlyMap<string, Pick<ConsensusOutput, "baseValue">>,
  mode: DraftMode,
): DraftPlayerRow[] {
  const positions = new Set<string>(MY_RANKINGS_POSITIONS);
  return rows
    .filter((r) => positions.has(r.position) && (mode !== "rookie" || r.rookie))
    .filter((r) => (consensus.get(r.playerId)?.baseValue ?? null) !== null)
    .sort(
      (a, b) =>
        (consensus.get(b.playerId)!.baseValue as number) -
          (consensus.get(a.playerId)!.baseValue as number) || a.sleeperRank - b.sleeperRank,
    )
    .slice(0, MY_RANKINGS_MAX_PLAYERS);
}

export function createBoard(
  key: MyRankingBoardKey,
  ordered: readonly Pick<DraftPlayerRow, "playerId" | "fullName" | "position" | "team">[],
  now = Date.now(),
): MyRankingBoard {
  return {
    version: MY_RANKINGS_SCHEMA_VERSION,
    mode: key.mode,
    superflex: key.superflex,
    entries: ordered.map(entryFromRow),
    tierBreaks: [],
    updatedAt: now,
  };
}

/**
 * Merge players that appear in the consensus order but not in the board
 * (REQ-MR-04). Each new player is inserted directly after the nearest player
 * that precedes it in consensus order (joining that player's tier), or at the
 * top when none precedes it. Name/team snapshots of existing entries are
 * refreshed. Existing order, tiers, notes and flags are kept.
 */
export function mergeNewPlayers(
  board: MyRankingBoard,
  consensusRows: readonly Pick<DraftPlayerRow, "playerId" | "fullName" | "position" | "team">[],
): { board: MyRankingBoard; added: number } {
  const known = new Set(board.entries.map((e) => e.playerId));
  const rowById = new Map(consensusRows.map((r) => [r.playerId, r]));
  let seq = toSequence(
    board.entries.map((e) => {
      const row = rowById.get(e.playerId);
      return row ? { ...e, name: row.fullName, position: row.position, team: row.team } : e;
    }),
    board.tierBreaks,
  );
  let added = 0;
  let predecessor: string | null = null;
  for (const row of consensusRows) {
    if (known.has(row.playerId)) {
      predecessor = row.playerId;
      continue;
    }
    const item: SeqItem = { kind: "player", entry: entryFromRow(row) };
    const at = predecessor === null ? 0 : seqIndexOf(seq, predecessor) + 1;
    seq = [...seq.slice(0, at), item, ...seq.slice(at)];
    known.add(row.playerId);
    predecessor = row.playerId;
    added++;
  }
  return { board: { ...board, ...fromSequence(seq) }, added };
}

// ─── Import / export ──────────────────────────────────────────────────────

export type ImportResult = { ok: true; board: MyRankingBoard } | { ok: false; error: string };

/** Validate a parsed JSON value as a ranking board (REQ-MR-10). */
export function validateBoard(raw: unknown): ImportResult {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Not a rankings file." };
  const o = raw as Record<string, unknown>;
  if (o["version"] !== MY_RANKINGS_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported version (expected ${MY_RANKINGS_SCHEMA_VERSION}).` };
  }
  if (!isDraftModeValue(o["mode"])) return { ok: false, error: "Invalid draft mode." };
  if (typeof o["superflex"] !== "boolean") return { ok: false, error: "Invalid format." };
  if (!Array.isArray(o["entries"])) return { ok: false, error: "Missing player list." };

  const seen = new Set<string>();
  const entries: MyRankingEntry[] = [];
  for (const e of o["entries"] as unknown[]) {
    if (!e || typeof e !== "object") return { ok: false, error: "Invalid player entry." };
    const r = e as Record<string, unknown>;
    const playerId = r["playerId"];
    if (typeof playerId !== "string" || playerId.trim() === "") {
      return { ok: false, error: "Player entry without playerId." };
    }
    if (seen.has(playerId)) continue; // keep the first (highest) occurrence
    seen.add(playerId);
    const entry: MyRankingEntry = {
      playerId,
      name: typeof r["name"] === "string" ? r["name"] : playerId,
      position: typeof r["position"] === "string" ? r["position"] : "",
      team: typeof r["team"] === "string" ? r["team"] : null,
    };
    if (typeof r["note"] === "string" && r["note"].trim()) {
      entry.note = r["note"].trim().slice(0, MY_RANKING_NOTE_MAX);
    }
    if (r["avoid"] === true) entry.avoid = true;
    entries.push(entry);
  }
  const rawBreaks = Array.isArray(o["tierBreaks"]) ? (o["tierBreaks"] as unknown[]) : [];
  const tierBreaks = normalizeTierBreaks(
    rawBreaks.filter((b): b is number => typeof b === "number"),
    entries.length,
  );
  const updatedAt = typeof o["updatedAt"] === "number" ? o["updatedAt"] : Date.now();
  return {
    ok: true,
    board: {
      version: MY_RANKINGS_SCHEMA_VERSION,
      mode: o["mode"] as DraftMode,
      superflex: o["superflex"] as boolean,
      entries,
      tierBreaks,
      updatedAt,
    },
  };
}

export function parseImport(text: string): ImportResult {
  try {
    return validateBoard(JSON.parse(text));
  } catch {
    return { ok: false, error: "File is not valid JSON." };
  }
}

export function exportFileName(key: MyRankingBoardKey): string {
  return `ffda-my-rankings-${boardId(key)}.json`;
}

// ─── Draft page integration ───────────────────────────────────────────────

/** Rank → value decay for My Rank; rookie boards are a smaller pool (like Flock rookie). */
export function myRankDecay(mode: DraftMode): number {
  return mode === "rookie" ? 25 : 100;
}

/** My rank (1-based) → 0–100 source value on the BaseValue scale (REQ-MR-12). */
export function myRankToValue(rank: number, mode: DraftMode): number {
  return 100 * rankToValue(rank, myRankDecay(mode));
}

/** What the Draft page needs from a board. */
export interface MyRankingContext {
  mode: DraftMode;
  /** 0–1 share of My Rank in BaseValue. */
  weight: number;
  rankById: Map<string, number>;
  tierById: Map<string, number>;
  avoidIds: Set<string>;
}

export function buildMyRankingContext(board: MyRankingBoard, weightPct: number): MyRankingContext {
  const tiers = assignTiers(board.entries.length, board.tierBreaks);
  const rankById = new Map<string, number>();
  const tierById = new Map<string, number>();
  const avoidIds = new Set<string>();
  board.entries.forEach((e, i) => {
    rankById.set(e.playerId, i + 1);
    tierById.set(e.playerId, tiers[i]);
    if (e.avoid) avoidIds.add(e.playerId);
  });
  return {
    mode: board.mode,
    weight: Math.max(0, Math.min(100, weightPct)) / 100,
    rankById,
    tierById,
    avoidIds,
  };
}

/**
 * Blend My Rank into consensus BaseValue (REQ-MR-12):
 *   BaseValue' = (1 − w) · consensus + w · myRankToValue(myRank)
 * then a ratio-preserving rescale so the best player is 100 again. Applied
 * after the aggregator (not as a raw source) so outlier trimming can never
 * drop the user's own opinion. Players not on the board keep their consensus
 * value; players only on the board get their My Rank value. Divergence is
 * left untouched. w = 0 returns the input map unchanged.
 */
export function blendMyRankBaseValues<T extends { baseValue: number | null }>(
  consensus: ReadonlyMap<string, T>,
  ctx: Pick<MyRankingContext, "weight" | "rankById" | "mode">,
): Map<string, T> {
  if (ctx.weight <= 0) return new Map(consensus);
  const w = ctx.weight;
  const blended = new Map<string, T>();
  for (const [pid, c] of consensus) {
    const rank = ctx.rankById.get(pid);
    if (rank === undefined) {
      blended.set(pid, c);
      continue;
    }
    const mine = myRankToValue(rank, ctx.mode);
    const bv = c.baseValue === null ? mine : (1 - w) * c.baseValue + w * mine;
    blended.set(pid, { ...c, baseValue: bv });
  }
  const max = Math.max(0, ...[...blended.values()].map((v) => v.baseValue ?? 0));
  if (!(max > 0)) return blended;
  for (const [pid, v] of blended) {
    if (v.baseValue !== null) blended.set(pid, { ...v, baseValue: (v.baseValue / max) * 100 });
  }
  return blended;
}

/**
 * Board tiers from the user's tiers (REQ-MR-13), for undrafted rows in DISPLAY
 * order. Keeps the Draft board's invariants: first row is Tier 1, tiers never
 * go back up while scrolling (running max), labels contiguous. Players not on
 * the board inherit the running tier. Positional tiers = the user's tiers
 * renumbered within each position.
 */
export function boardTiersFromMyTiers(
  displayOrder: readonly { playerId: string; position: string }[],
  tierById: ReadonlyMap<string, number>,
): Map<string, BoardTierInfo> {
  const pool = displayOrder.slice(0, BOARD_TIER_POOL_LIMIT);
  const out = new Map<string, BoardTierInfo>();
  if (pool.length === 0) return out;

  let running = tierById.get(pool[0].playerId) ?? 1;
  const raw: { playerId: string; position: string; tier: number }[] = [];
  for (const r of pool) {
    running = Math.max(running, tierById.get(r.playerId) ?? running);
    raw.push({ playerId: r.playerId, position: r.position, tier: running });
  }

  const overall = [...new Set(raw.map((r) => r.tier))].sort((a, b) => a - b);
  const overallRenumber = new Map(overall.map((t, i) => [t, i + 1]));
  const posTiers = new Map<string, number[]>();
  for (const r of raw) {
    const list = posTiers.get(r.position) ?? [];
    if (!list.includes(r.tier)) list.push(r.tier);
    posTiers.set(r.position, list);
  }
  const posTierSize = new Map<string, number>();
  for (const r of raw) {
    const key = `${r.position}:${r.tier}`;
    posTierSize.set(key, (posTierSize.get(key) ?? 0) + 1);
  }
  for (const r of raw) {
    const posList = (posTiers.get(r.position) ?? []).sort((a, b) => a - b);
    out.set(r.playerId, {
      tier: overallRenumber.get(r.tier) ?? 1,
      posTier: posList.indexOf(r.tier) + 1,
      lastInPosTier: (posTierSize.get(`${r.position}:${r.tier}`) ?? 0) === 1,
    });
  }
  return out;
}

/** Stable partition: non-avoided first (REQ-MR-14). */
export function avoidLast<T>(items: readonly T[], isAvoided: (item: T) => boolean): T[] {
  return [...items.filter((i) => !isAvoided(i)), ...items.filter((i) => isAvoided(i))];
}
