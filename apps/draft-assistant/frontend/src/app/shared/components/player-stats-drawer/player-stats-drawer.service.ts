import { Injectable, signal } from "@angular/core";

/** Optional label/value chips shown above the stats (e.g. ranking sources from the caller). */
export interface DrawerChip {
  label: string;
  value: string;
}

/** Opens the app-wide player stats drawer (rendered once in the app shell). */
@Injectable({ providedIn: "root" })
export class PlayerStatsDrawerService {
  readonly playerId = signal<string | null>(null);
  readonly chips = signal<DrawerChip[]>([]);

  open(playerId: string, chips: DrawerChip[] = []): void {
    this.chips.set(chips);
    this.playerId.set(playerId);
  }

  close(): void {
    this.playerId.set(null);
    this.chips.set([]);
  }
}
