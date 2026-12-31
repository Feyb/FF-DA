/**
 * Tier dividers behave like items of the list, so that moving a player never changes another
 * player's tier.
 */
import type { DraftPlayerRow } from "../../core/models";
import type { ConsensusOutput } from "../../core/services/consensus-aggregator.service";
import { rankToValue } from "../../core/services/consensus-aggregator.service";
import type { DraftMode } from "../draft/config/mode-weights";

export const MY_RANKINGS_SCHEMA_VERSION = 1;
export const MY_RANKINGS_MAX_PLAYERS = 400;
export const MY_RANKINGS_POSITIONS = ["QB", "RB", "WR", "TE"] as const;
export const MY_RANKINGS_MODES: readonly DraftMode[] = ["startup", "rookie", "redraft"];
export const DEFAULT_MY_RANK_WEIGHT_PCT = 50;
export const AVOID_WCS_FACTOR = 0.85;
/** Keeps localStorage small. */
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

export function normalizeTierBreaks(breaks: readonly number[], n: number): number[] {
  return [...new Set(breaks.filter((b) => Number.isInteger(b) && b > 0 && b < n))].sort(
    (a, b) => a - b,
  );
}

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

export function toggleTierBreak(board: MyRankingBoard, index: number): MyRankingBoard {
  const n = board.entries.length;
  if (index <= 0 || index >= n) return board;
  const has = board.tierBreaks.includes(index);
  const next = has ? board.tierBreaks.filter((b) => b !== index) : [...board.tierBreaks, index];
  return { ...board, tierBreaks: normalizeTierBreaks(next, n) };
}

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

/**
 * Works the same in a filtered view: the target is the visible neighbour at the drop position.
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

export function moveToRank(board: MyRankingBoard, playerId: string, rank: number): MyRankingBoard {
  const n = board.entries.length;
  if (n === 0 || !Number.isFinite(rank)) return board;
  const index = Math.max(0, Math.min(n - 1, Math.round(rank) - 1));
  return moveRelativeTo(board, playerId, board.entries[index].playerId);
}

/** `visibleIds` must be in board order. */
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

export function entryFromRow(
  row: Pick<DraftPlayerRow, "playerId" | "fullName" | "position" | "team">,
): MyRankingEntry {
  return { playerId: row.playerId, name: row.fullName, position: row.position, team: row.team };
}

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

export type ImportResult = { ok: true; board: MyRankingBoard } | { ok: false; error: string };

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

/** Rookie boards are a smaller pool, like Flock's rookie ranking. */
export function myRankDecay(mode: DraftMode): number {
  return mode === "rookie" ? 25 : 100;
}

export function myRankToValue(rank: number, mode: DraftMode): number {
  return 100 * rankToValue(rank, myRankDecay(mode));
}

export interface MyRankingContext {
  mode: DraftMode;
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
 * Applied after the aggregator and not as another source, so that outlier trimming can never drop
 * the user's own opinion.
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

export function avoidLast<T>(items: readonly T[], isAvoided: (item: T) => boolean): T[] {
  return [...items.filter((i) => !isAvoided(i)), ...items.filter((i) => isAvoided(i))];
}
