import { inject, Injectable } from "@angular/core";
import { toObservable } from "@angular/core/rxjs-interop";
import { catchError, combineLatest, defer, map, Observable, of, shareReplay } from "rxjs";
import { NflverseService } from "../adapters/nflverse/nflverse.service";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import { lastWeeks, MIN_HINT_GAMES, type TradeHint, tradeHint } from "../utils/trade-hint.util";
import { PlayerStatsService } from "./player-stats.service";

export interface TradeHintReport {
  season: number;
  /** The last 4 weeks with data. */
  weeks: number[];
  seasonEnded: boolean;
  enoughGames: boolean;
  /** Only players who are Buy low or Sell high, by Sleeper ID. */
  hints: Map<string, TradeHint>;
}

export function hintPeriod({ season, seasonEnded }: TradeHintReport): string {
  return seasonEnded ? `end of season ${season}` : "last 4 weeks";
}

export function hintPeriodWithWeeks({ season, weeks, seasonEnded }: TradeHintReport): string {
  const range = `weeks ${weeks[0]} to ${weeks[weeks.length - 1]}`;
  return seasonEnded ? `End of season ${season}, ${range}` : `Season ${season}, ${range}`;
}

/** One source for every page that shows Buy low or Sell high, so that they always agree. */
@Injectable({ providedIn: "root" })
export class TradeHintService {
  private readonly nflverse = inject(NflverseService);
  private readonly sleeper = inject(SleeperService);
  private readonly scoring$ = toObservable(inject(PlayerStatsService).scoring);

  /** Null without a selected league or without data. Nothing is loaded before the first use. */
  readonly report$: Observable<TradeHintReport | null> = defer(() =>
    combineLatest([
      this.nflverse.expectedPoints$,
      this.sleeper.getAllPlayers().pipe(catchError(() => of(null))),
      this.sleeper.getNflState().pipe(catchError(() => of(null))),
      this.scoring$,
    ]),
  ).pipe(
    map(([players, catalog, nflState, scoring]) => {
      if (!players.size || !catalog || !scoring) return null;
      const weeks = lastWeeks(players.values());
      const hints = new Map<string, TradeHint>();
      for (const [id, player] of players) {
        const hint = tradeHint(player.weeks, weeks, catalog[id]?.position, scoring);
        if (hint) hints.set(id, hint);
      }
      const [{ season }] = players.values();
      return {
        season,
        weeks,
        seasonEnded:
          !!nflState && (nflState.season_type !== "regular" || nflState.season !== String(season)),
        enoughGames: weeks.length >= MIN_HINT_GAMES,
        hints,
      };
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );
}
