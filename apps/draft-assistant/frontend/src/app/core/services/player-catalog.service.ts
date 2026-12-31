import { computed, inject, Injectable } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { catchError, of } from "rxjs";
import { SleeperService } from "../adapters/sleeper/sleeper.service";
import type { SleeperCatalogPlayer } from "../models";

export interface CatalogPlayerInfo {
  id: string;
  name: string;
  position: string;
  team: string | null;
  hasEspnId: boolean;
}

const FANTASY_POSITIONS = new Set(["QB", "RB", "WR", "TE", "K"]);

/** Injecting it starts the catalog download if nothing else has. */
@Injectable({ providedIn: "root" })
export class PlayerCatalogService {
  private readonly sleeper = inject(SleeperService);

  readonly players = toSignal(
    this.sleeper
      .getAllPlayers()
      .pipe(catchError(() => of({} as Record<string, SleeperCatalogPlayer>))),
    { initialValue: {} as Record<string, SleeperCatalogPlayer> },
  );

  readonly loaded = computed(() => Object.keys(this.players()).length > 0);

  readonly searchable = computed((): CatalogPlayerInfo[] =>
    Object.entries(this.players())
      .filter(([, p]) => p.active && FANTASY_POSITIONS.has(p.position ?? "") && p.team)
      .map(([id]) => this.info(id)),
  );

  info(id: string): CatalogPlayerInfo {
    const p = this.players()[id];
    const name =
      p?.full_name ??
      ([p?.first_name, p?.last_name].filter(Boolean).join(" ") || (p ? id : `Player ${id}`));
    return {
      id,
      name,
      position: p?.position ?? "",
      team: p?.team ?? null,
      hasEspnId: p?.espn_id !== null && p?.espn_id !== undefined && p?.espn_id !== "",
    };
  }
}
