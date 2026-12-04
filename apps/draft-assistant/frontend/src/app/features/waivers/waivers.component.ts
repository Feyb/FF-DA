import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { MatButtonModule } from "@angular/material/button";
import { MatChipsModule } from "@angular/material/chips";
import { MatIconModule } from "@angular/material/icon";
import { MatSlideToggleModule } from "@angular/material/slide-toggle";
import { AppStore } from "../../core/state/app.store";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { PageHeaderComponent } from "../../shared/components/page-header";
import { PlayerCardComponent } from "../../shared/components/player-card";
import { WaiversStore } from "./waivers.store";
import { WAIVER_POSITIONS, WAIVER_WEIGHTS, WaiverPosition, WaiverSuggestion } from "./waivers.util";

@Component({
  selector: "app-waivers",
  templateUrl: "./waivers.component.html",
  styleUrl: "./waivers.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [WaiversStore],
  imports: [
    DecimalPipe,
    MatButtonModule,
    MatChipsModule,
    MatIconModule,
    MatSlideToggleModule,
    ErrorStateComponent,
    LoadingStateComponent,
    PageHeaderComponent,
    PlayerCardComponent,
  ],
})
export class WaiversComponent {
  protected readonly store = inject(WaiversStore);
  protected readonly appStore = inject(AppStore);
  protected readonly positions = WAIVER_POSITIONS;

  /** Positions where the user's weakest eligible starter is below the need threshold. */
  protected readonly needs = computed(() => {
    const weakest = this.store.weakest();
    if (!weakest) return [];
    return WAIVER_POSITIONS.filter((pos) => {
      const v = weakest[pos];
      return v !== null && v < WAIVER_WEIGHTS.needThreshold;
    });
  });

  protected readonly dropLabel = computed((): string | null => {
    const drop = this.store.drop();
    if (!drop) return null;
    if (drop.kind === "open-spot") return "Open roster spot — no drop needed";
    if (drop.kind === "none") return "No droppable bench player";
    return null;
  });

  protected isSelected(position: WaiverPosition): boolean {
    return this.store.positions().includes(position);
  }

  protected cardData(s: WaiverSuggestion) {
    return {
      playerId: s.playerId,
      fullName: s.fullName,
      position: s.position,
      team: s.team,
      age: s.age,
      ktcRank: null,
      overallTier: null,
      flockAverageTier: null,
    };
  }
}
