import { computed, inject, Injectable, linkedSignal, signal } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { forkJoin, map, type Observable, of, startWith, switchMap } from "rxjs";
import { SleeperAdpService } from "../../../core/adapters/sleeper/sleeper-adp.service";
import { DraftHistoryStore } from "../../../core/services/draft-history/draft-history.store";
import type {
  CurrentDraft,
  HistoryDraft,
} from "../../../core/services/draft-history/draft-history.util";
import { pickSleeperAdpList } from "../../../core/services/player-normalization.service";
import { DraftStore } from "../draft.store";
import { isSuperflexDraft } from "../utils/draft-format.util";
import { boardNote, type BoardNote, buildManagerProfile } from "./manager-profile.util";

type AdpByDraft = ReadonlyMap<string, ReadonlyMap<string, number>>;
interface SeasonAdp {
  status: "loading" | "ready" | "missing";
  byDraft: AdpByDraft;
}

const NO_ADP: AdpByDraft = new Map();

/** The habits of the managers in the opened draft, for the board and the profile (REQ-MP). */
@Injectable()
export class ManagerProfilesService {
  private readonly draft = inject(DraftStore);
  private readonly history = inject(DraftHistoryStore);
  private readonly adp = inject(SleeperAdpService);

  /** The roster whose profile is open. */
  readonly openRosterId = signal<number | null>(null);
  /** Stays while the sheet closes, so that it does not turn empty. */
  private readonly shownRosterId = linkedSignal<number | null, number | null>({
    source: this.openRosterId,
    computation: (id, previous) => id ?? previous?.value ?? null,
  });

  private readonly currentDraft = computed(
    (): CurrentDraft => ({
      mode: this.draft.draftMode(),
      superflex: isSuperflexDraft(this.draft.selectedDraft(), this.draft.draftLeague()),
      ownLeagueIds: this.history.ownLeagueIds(),
      now: Date.now(),
    }),
    // Each poll brings a new draft object.
    {
      equal: (a, b) =>
        a.mode === b.mode && a.superflex === b.superflex && a.ownLeagueIds === b.ownLeagueIds,
    },
  );

  private readonly managerIdByRoster = computed(() => this.draft.managerIdByRoster(), {
    equal: (a, b) => [...a].join() === [...b].join(),
  });

  /** By roster. A manager has no entry while it is not known if he has a history. */
  readonly boardNotes = computed((): ReadonlyMap<number, BoardNote> => {
    const isReady = this.history.status() === "ready";
    const draftsByManager = this.history.draftsByManager();
    return new Map(
      [...this.managerIdByRoster()].flatMap(([rosterId, managerId]) => {
        const drafts = draftsByManager.get(managerId) ?? [];
        if (drafts.length === 0 && !isReady) return [];
        const profile = buildManagerProfile(managerId, drafts, this.currentDraft());
        return [[rosterId, boardNote(profile)] as const];
      }),
    );
  });

  private readonly shownManager = computed(() => {
    const rosterId = this.shownRosterId();
    const managerId = rosterId === null ? null : this.managerIdByRoster().get(rosterId);
    return managerId ? { rosterId: rosterId!, managerId } : null;
  });
  private readonly shownDrafts = computed(
    () => this.history.draftsByManager().get(this.shownManager()?.managerId ?? "") ?? [],
  );

  /** Several megabytes for each season, so it loads when a profile opens. */
  readonly seasonAdp = toSignal(
    toObservable(this.shownDrafts).pipe(switchMap((drafts) => this.loadAdp(drafts))),
    { initialValue: { status: "loading", byDraft: NO_ADP } satisfies SeasonAdp as SeasonAdp },
  );

  readonly shownProfile = computed(() => {
    const manager = this.shownManager();
    if (!manager) return null;
    return {
      name:
        this.draft.rosterDisplayNames()[String(manager.rosterId)] ?? `Roster ${manager.rosterId}`,
      avatarId: this.draft.rosterAvatarIds()[String(manager.rosterId)] ?? null,
      ...buildManagerProfile(
        manager.managerId,
        this.shownDrafts(),
        this.currentDraft(),
        this.seasonAdp().byDraft,
      ),
    };
  });

  private loadAdp(drafts: HistoryDraft[]): Observable<SeasonAdp> {
    const lists = drafts.flatMap((draft) => {
      const list = pickSleeperAdpList({
        mode: draft.mode,
        isSuperflex: draft.superflex,
        receptionPoints: draft.receptionPoints,
      });
      return list ? [{ draft, list }] : [];
    });
    if (lists.length === 0) return of({ status: "ready", byDraft: NO_ADP });
    return forkJoin(
      lists.map(({ draft, list }) =>
        this.adp.getAdp(draft.season, list).pipe(map((adp) => [draft.draftId, adp] as const)),
      ),
    ).pipe(
      map(
        (entries): SeasonAdp => ({
          status: entries.some(([, adp]) => adp.size > 0) ? "ready" : "missing",
          byDraft: new Map(entries),
        }),
      ),
      startWith<SeasonAdp>({ status: "loading", byDraft: NO_ADP }),
    );
  }
}
