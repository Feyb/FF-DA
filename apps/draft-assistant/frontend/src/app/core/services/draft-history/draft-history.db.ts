import { Injectable } from "@angular/core";
import type { HistoryDraft, HistoryPick } from "./draft-history.util";

/** The finished drafts of one manager, as far as they are stored. */
export interface StoredManager {
  managerId: string;
  draftIds: string[];
  /** When the list of drafts was last read completely; 0 when something was missing. */
  checkedAt: number;
}

export interface StoredLeague {
  leagueId: string;
  /** With the earlier seasons. */
  ownLeagueIds: string[];
}

type PackedPick = [
  pickNo: number,
  round: number,
  manager: number,
  playerId: string,
  position: string,
  team: string | null,
  rookie: 0 | 1,
];
/** Pick rows without field names and with a number per manager take far less space. */
type PackedDraft = Omit<HistoryDraft, "picks"> & {
  managers: (string | null)[];
  picks: PackedPick[];
};

interface Stores {
  drafts: PackedDraft;
  managers: StoredManager;
  leagues: StoredLeague;
}

const DB_NAME = "ffda-draft-history";
/** Count up when the stored shape changes; the history then loads again. */
const DB_VERSION = 2;
const KEY_PATHS: Record<keyof Stores, string> = {
  drafts: "draftId",
  managers: "managerId",
  leagues: "leagueId",
};
const STORE_NAMES = Object.keys(KEY_PATHS) as (keyof Stores)[];

/**
 * The draft history on this device (ADR 0011). A browser that refuses IndexedDB, as some private
 * windows do, behaves like one with nothing stored.
 */
@Injectable({ providedIn: "root" })
export class DraftHistoryDb {
  private database: Promise<IDBDatabase> | undefined;

  async drafts(draftIds: string[]): Promise<HistoryDraft[]> {
    return (await this.getMany("drafts", draftIds)).map(unpack);
  }

  managers(managerIds: string[]): Promise<StoredManager[]> {
    return this.getMany("managers", managerIds);
  }

  async league(leagueId: string): Promise<StoredLeague | undefined> {
    return (await this.getMany("leagues", [leagueId]))[0];
  }

  putDraft(draft: HistoryDraft): Promise<void> {
    return this.putMany("drafts", [pack(draft)]);
  }

  putManagers(managers: StoredManager[]): Promise<void> {
    return this.putMany("managers", managers);
  }

  putLeague(league: StoredLeague): Promise<void> {
    return this.putMany("leagues", [league]);
  }

  /** Unlike the other methods it reports an error, because the user asked for the deletion. */
  async clear(): Promise<void> {
    const database = await this.open().catch(() => null);
    if (!database) return; // Nothing could be stored either.
    const transaction = database.transaction(STORE_NAMES, "readwrite");
    for (const name of STORE_NAMES) transaction.objectStore(name).clear();
    await finished(transaction);
  }

  private async getMany<K extends keyof Stores>(name: K, keys: string[]): Promise<Stores[K][]> {
    if (keys.length === 0) return [];
    try {
      const transaction = (await this.open()).transaction(name, "readonly");
      const requests = keys.map(
        (key) => transaction.objectStore(name).get(key) as IDBRequest<Stores[K] | undefined>,
      );
      await finished(transaction);
      return requests.flatMap(({ result }) => (result ? [result] : []));
    } catch {
      return [];
    }
  }

  private async putMany<K extends keyof Stores>(name: K, values: Stores[K][]): Promise<void> {
    try {
      const transaction = (await this.open()).transaction(name, "readwrite");
      for (const value of values) transaction.objectStore(name).put(value);
      await finished(transaction);
    } catch {
      // The history is a copy; without it the next visit loads the drafts again.
    }
  }

  private open(): Promise<IDBDatabase> {
    return (this.database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const { result } = request;
        for (const name of Array.from(result.objectStoreNames)) result.deleteObjectStore(name);
        for (const name of STORE_NAMES) {
          result.createObjectStore(name, { keyPath: KEY_PATHS[name] });
        }
      };
      // Another tab with an older version is open.
      request.onblocked = () => reject(new Error("The draft history is in use by an older page"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }));
  }
}

function finished(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

function pack(draft: HistoryDraft): PackedDraft {
  const managers = [...new Set(draft.picks.map((pick) => pick.managerId))];
  const numbers = new Map(managers.map((id, index) => [id, index]));
  return {
    ...draft,
    managers,
    picks: draft.picks.map(
      (p): PackedPick => [
        p.pickNo,
        p.round,
        numbers.get(p.managerId)!,
        p.playerId,
        p.position,
        p.team,
        p.rookie ? 1 : 0,
      ],
    ),
  };
}

function unpack({ managers, ...draft }: PackedDraft): HistoryDraft {
  return {
    ...draft,
    picks: draft.picks.map(
      ([pickNo, round, manager, playerId, position, team, rookie]): HistoryPick => ({
        pickNo,
        round,
        managerId: managers[manager],
        playerId,
        position,
        team,
        rookie: rookie === 1,
      }),
    ),
  };
}
