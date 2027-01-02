import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { ZardSidebarImports } from "@/shared/components/sidebar";
import { DraftHistoryStore } from "../../../core/services/draft-history/draft-history.store";
import { PlayerCatalogService } from "../../../core/services/player-catalog.service";
import { FANTASY_POSITIONS } from "../../../core/utils/fantasy-stats.util";
import {
  SidePanelContentDirective,
  SidePanelHeaderComponent,
} from "../../../shared/components/side-panel";
import { SleeperImageDirective } from "../../../shared/directives/sleeper-image.directive";
import type { DraftMode } from "../config/mode-weights";
import { ManagerProfilesService } from "./manager-profiles.service";

@Component({
  selector: "app-manager-profile",
  templateUrl: "./manager-profile.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet,
    SidePanelContentDirective,
    SidePanelHeaderComponent,
    ZardSidebarImports,
    SleeperImageDirective,
  ],
})
export class ManagerProfileComponent {
  protected readonly profiles = inject(ManagerProfilesService);
  protected readonly history = inject(DraftHistoryStore);
  protected readonly catalog = inject(PlayerCatalogService);
  protected readonly kindLabels: Record<DraftMode, string> = {
    startup: "startup",
    rookie: "rookie",
    redraft: "redraft",
  };
  protected readonly positions = FANTASY_POSITIONS;

  protected readonly hasOtherPositions = computed(() =>
    this.profiles.shownProfile()?.rounds?.rows.some((row) => row.other > 0),
  );

  protected percent(share: number): string {
    return `${Math.round(share * 100)}%`;
  }
}
