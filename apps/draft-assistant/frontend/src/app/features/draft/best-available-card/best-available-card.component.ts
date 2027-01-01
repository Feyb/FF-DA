import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { DecimalPipe } from "@angular/common";
import { ZardButtonComponent } from "@/shared/components/button";
import { NgIcon } from "@ng-icons/core";
import { BestAvailableEntry, DraftStore, rankForSortSource } from "../draft.store";
import { adpDeltaLabel, effGradeFromScore, sortSourceShortLabel } from "../draft-display.util";
import { SleeperImageDirective } from "../../../shared/directives/sleeper-image.directive";
import { adpDeltaTone, gradeTone, scoreTone } from "../../../shared/utils/tones";
import { DraftPlayerRow } from "../../../core/models";
import { PickExplanationComponent } from "../pick-explanation/pick-explanation.component";
import { AiSettingsStore } from "../../../core/services/ai/ai-settings.store";
import { AiAssistantStore } from "../ai-assistant/ai-assistant.store";
import { AiSetupCardComponent } from "../ai-assistant/ai-setup-card.component";
import { injectIsAiDesktop } from "../ai-assistant/ai-layout.util";

@Component({
  selector: "app-best-available-card",
  templateUrl: "./best-available-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    ZardButtonComponent,
    NgIcon,
    SleeperImageDirective,
    PickExplanationComponent,
    AiSetupCardComponent,
  ],
})
export class BestAvailableCardComponent {
  protected readonly store = inject(DraftStore);
  protected readonly adpDeltaLabel = adpDeltaLabel;
  protected readonly adpDeltaTone = adpDeltaTone;
  protected readonly scoreTone = scoreTone;
  protected readonly aiSettings = inject(AiSettingsStore);
  protected readonly aiStore = inject(AiAssistantStore);
  protected readonly isAiDesktop = injectIsAiDesktop();

  protected whyThisPick(event: Event, entry: BestAvailableEntry): void {
    event.stopPropagation();
    if (!entry.player || this.aiStore.isStreaming()) return;
    this.aiStore.openPanel();
    void this.aiStore.explainPick(entry.player.playerId, entry.player.fullName);
  }

  protected pills(player: DraftPlayerRow): { label: string; value: string; tone?: string }[] {
    const source = this.store.sortSource();
    const rank =
      source === "weightedComposite"
        ? this.store.rankingPlaceByPlayer().get(player.playerId)
        : rankForSortSource(player, source);
    const grade = effGradeFromScore(this.store.effScoreByPlayer().get(player.playerId));
    return [
      ...(rank != null ? [{ label: sortSourceShortLabel(source), value: `#${rank}` }] : []),
      ...(player.rankingTier !== null ? [{ label: "Tier", value: `T${player.rankingTier}` }] : []),
      ...(grade ? [{ label: "Eff", value: grade, tone: gradeTone(grade) }] : []),
    ];
  }
}
