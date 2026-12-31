import { ChangeDetectionStrategy, Component, computed, inject, linkedSignal } from "@angular/core";
import { NgClass } from "@angular/common";
import { ZardSidebarImports } from "@/shared/components/sidebar";
import { ZardTooltipImports } from "@/shared/components/tooltip";
import { DraftStore } from "../draft.store";
import {
  PlayerSidebarContentDirective,
  PlayerSidebarHeaderComponent,
} from "../../../shared/components/player-sidebar";
import { PlayerStatsPanelComponent } from "../../../shared/components/player-stats-panel/player-stats-panel.component";

@Component({
  selector: "app-player-detail-drawer",
  templateUrl: "./player-detail-drawer.component.html",
  styleUrl: "./player-detail-drawer.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgClass,
    ZardSidebarImports,
    ZardTooltipImports,
    PlayerSidebarContentDirective,
    PlayerSidebarHeaderComponent,
    PlayerStatsPanelComponent,
  ],
})
export class PlayerDetailDrawerComponent {
  protected readonly store = inject(DraftStore);

  private readonly shownId = linkedSignal<string | null, string | null>({
    source: this.store.selectedDetailPlayerId,
    computation: (id, previous) => id ?? previous?.value ?? null,
  });

  protected readonly detail = computed(() => {
    const id = this.shownId();
    if (!id) return null;
    const row = this.store.enrichedRows().find((r) => r.playerId === id) ?? null;
    if (!row) return null;

    return {
      row,
      nflStats: this.store.playerStatsMap().get(id) ?? null,
      pfrStats: this.store.pfrStatsMap().get(id) ?? null,
      ngsStats: this.store.ngsStatsMap().get(id) ?? null,
      ffOpp: this.store.ffOppMap().get(id) ?? null,
      nflPick: this.store.draftPicksMap().get(id) ?? null,
      needMult: this.store.needMultiplierByPlayer().get(id) ?? null,
      mc: this.store.mcConfidenceByPlayer().get(id) ?? null,
      eff: this.store.effScoreByPlayer().get(id) ?? null,
    };
  });

  protected fmtNum(val: number | null | undefined, decimals = 0): string {
    if (val == null || !isFinite(val)) return "—";
    return val.toFixed(decimals);
  }

  protected fmtPct(val: number | null | undefined): string {
    if (val == null || !isFinite(val)) return "—";
    return `${Math.round(val * 100)}%`;
  }

  protected trendLabel(val: number | null | undefined): string {
    if (val == null) return "—";
    return val > 0 ? `+${val}` : String(val);
  }

  protected trendClass(val: number | null | undefined): string {
    if (val == null) return "";
    return val > 0 ? "trend-up" : val < 0 ? "trend-down" : "";
  }

  protected effGradeLabel(eff: number | null): string {
    if (eff === null) return "—";
    if (eff >= 1.5) return "A+";
    if (eff >= 0.75) return "A";
    if (eff >= 0) return "B";
    if (eff >= -0.75) return "C";
    return "D";
  }

  protected effGradeClass(eff: number | null): string {
    if (eff === null) return "";
    if (eff >= 0.75) return "eff-a";
    if (eff >= 0) return "eff-b";
    if (eff >= -0.75) return "eff-c";
    return "eff-d";
  }
}
