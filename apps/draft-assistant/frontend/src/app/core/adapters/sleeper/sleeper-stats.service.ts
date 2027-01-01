import { HttpClient } from "@angular/common/http";
import { computed, inject, Injectable } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { catchError, map, of, switchMap } from "rxjs";
import { SleeperPlayerStats } from "../../models";
import { AppStore } from "../../state/app.store";
import { cachedBy } from "../../utils/live-data.util";

@Injectable({ providedIn: "root" })
export class SleeperStatsService {
  private readonly http = inject(HttpClient);
  private readonly appStore = inject(AppStore);

  private readonly fetchStats = cachedBy((year: number) =>
    this.http
      .get<Record<string, SleeperPlayerStats>>(`assets/sleeper-stats/players-${year}.json`)
      .pipe(
        map((raw) => new Map(Object.entries(raw ?? {}))),
        catchError((err: unknown) => {
          console.warn(`[SleeperStatsService] stats asset unavailable for year ${year}`, err);
          return of(new Map<string, SleeperPlayerStats>());
        }),
      ),
  );

  /** Stats of the selected league's season. */
  readonly leagueSeasonStats = toSignal(
    toObservable(
      computed(() => {
        const season = this.appStore.selectedLeague()?.season;
        return season ? Number(season) : new Date().getUTCFullYear() - 1;
      }),
    ).pipe(switchMap((year) => this.fetchStats(year))),
    { initialValue: new Map<string, SleeperPlayerStats>() },
  );
}
