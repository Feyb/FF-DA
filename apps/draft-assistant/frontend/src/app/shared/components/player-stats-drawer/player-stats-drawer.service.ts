import { Injectable, signal } from "@angular/core";

export interface DrawerChip {
  label: string;
  value: string;
}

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
