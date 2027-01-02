import { inject, Injectable } from "@angular/core";
import { catchError, forkJoin, map, type Observable, of, switchMap, timeout } from "rxjs";
import { SleeperService } from "../../core/adapters/sleeper/sleeper.service";
import type { League, LeagueRoster, SleeperDraft } from "../../core/models";
import type { DraftMode } from "../draft/config/mode-weights";
import { resolveDraftMode } from "../draft/utils/draft-format.util";
import { draftOrder, teamsOf, tradesForSeason } from "./league-draft.util";
import type { DraftSituation } from "./mock-draft-description.util";
import { MOCK_MAX_TEAMS, MOCK_MIN_TEAMS } from "./mock-draft-engine.util";

const TIMEOUT_MS = 10_000;

export type MissingPart = "traded picks" | "keepers" | "your seat";

/** What the mock can take from the league's draft of one type. */
export type LeagueDraft =
  | {
      state: "ready";
      situation: DraftSituation;
      teams: number;
      /** Null if Sleeper does not say it. */
      rounds: number | null;
      missing: MissingPart[];
    }
  | { state: "failed" }
  | { state: "wrong size"; teams: number };

export interface LeagueDrafts {
  leagueId: string;
  /** A type without an entry has no unfinished draft with an order. */
  byMode: Partial<Record<DraftMode, LeagueDraft>>;
}

const FAILED: LeagueDraft = { state: "failed" };

/** Undefined stands for a request that failed, as Sleeper answers null for some empty lists. */
const attempt = <T>(request: Observable<T>): Observable<T | undefined> =>
  request.pipe(
    timeout(TIMEOUT_MS),
    catchError(() => of(undefined)),
  );

@Injectable({ providedIn: "root" })
export class LeagueDraftLoader {
  private readonly sleeper = inject(SleeperService);

  /** Never fails: what could not be loaded is part of the answer. */
  load(league: League, userId: string | null): Observable<LeagueDrafts> {
    const leagueId = league.league_id;
    return attempt(this.sleeper.getLeagueDrafts(leagueId)).pipe(
      switchMap((drafts): Observable<LeagueDrafts> => {
        if (drafts === undefined) {
          return of({ leagueId, byMode: { startup: FAILED, rookie: FAILED, redraft: FAILED } });
        }
        const open = (drafts ?? []).filter((d) => d.status !== "complete" && d.type !== "auction");
        if (open.length === 0) return of({ leagueId, byMode: {} });
        return attempt(this.sleeper.getLeagueRosters(leagueId)).pipe(
          switchMap((rosters) => forkJoin(open.map((d) => this.loadDraft(d, rosters, userId)))),
          map((loaded) => {
            const byMode: LeagueDrafts["byMode"] = {};
            // Sleeper lists the newest draft first.
            loaded.forEach((draft, i) => {
              const mode = resolveDraftMode(open[i], league);
              if (!draft || byMode[mode]?.state === "ready") return;
              if (!byMode[mode] || draft.state === "ready") byMode[mode] = draft;
            });
            return { leagueId, byMode };
          }),
        );
      }),
    );
  }

  private loadDraft(
    { draft_id }: SleeperDraft,
    rosters: LeagueRoster[] | undefined,
    userId: string | null,
  ): Observable<LeagueDraft | null> {
    return forkJoin([
      // The list of drafts does not say which team has which slot.
      attempt(this.sleeper.getDraft(draft_id)),
      attempt(this.sleeper.getTradedDraftPicks(draft_id)),
      attempt(this.sleeper.getDraftPicks(draft_id)),
    ]).pipe(
      map(([draft, trades, picks]): LeagueDraft | null => {
        if (!draft) return FAILED;
        const order = draftOrder(draft, rosters ?? null);
        if (!order) {
          const needsRosters = !rosters && Object.keys(draft.draft_order ?? {}).length > 0;
          return needsRosters ? FAILED : null;
        }
        const teams = teamsOf(draft);
        if (teams < MOCK_MIN_TEAMS || teams > MOCK_MAX_TEAMS) return { state: "wrong size", teams };
        const userSlot = draft.draft_order?.[userId ?? ""];
        const userRosterId =
          rosters?.find((r) => userId !== null && r.owner_id === userId)?.roster_id ??
          order[String(userSlot)] ??
          null;
        const missing: MissingPart[] = [];
        if (trades === undefined) missing.push("traded picks");
        if (picks === undefined) missing.push("keepers");
        if (!rosters && userRosterId === null) missing.push("your seat");
        return {
          state: "ready",
          situation: {
            draft: { type: draft.type, settings: draft.settings, slot_to_roster_id: order },
            tradedPicks: tradesForSeason(trades ?? [], draft.season),
            keepers: picks ?? [],
            userRosterId,
          },
          teams,
          rounds: Number(draft.settings?.["rounds"]) || null,
          missing,
        };
      }),
    );
  }
}
