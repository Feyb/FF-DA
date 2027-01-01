import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { ZardBadgeComponent } from "@/shared/components/badge";
import { NgIcon } from "@ng-icons/core";
import {
  getSleeperDraftNameLabel,
  getSleeperDraftScoringLabel,
  getSleeperDraftStatusLabel,
  getSleeperDraftTypeLabel,
  getSleeperUserDraftPosition,
  SleeperUserDraftPosition,
} from "../../../core/adapters/sleeper/sleeper-draft.util";
import { SleeperDraft } from "../../../core/models";
import { AppStore } from "../../../core/state/app.store";
import { DraftStore } from "../draft.store";
import { adpDeltaLabel } from "../draft-display.util";
import { adpDeltaTone } from "../../../shared/utils/tones";
import { ordinal } from "../../../core/utils/format.util";
import { PositionNeed } from "../utils/roster-strength.util";
import { DraftStrategyCurveComponent } from "../draft-strategy-curve/draft-strategy-curve.component";
import { AiSettingsStore } from "../../../core/services/ai/ai-settings.store";
import { AiAssistantStore } from "../ai-assistant/ai-assistant.store";
import { AiAssistantPanelComponent } from "../ai-assistant/ai-assistant-panel.component";
import { AiSetupCardComponent } from "../ai-assistant/ai-setup-card.component";
import { injectIsAiDesktop } from "../ai-assistant/ai-layout.util";

@Component({
  selector: "app-draft-sidebar",
  templateUrl: "./draft-sidebar.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ZardBadgeComponent,
    NgIcon,
    DraftStrategyCurveComponent,
    AiAssistantPanelComponent,
    AiSetupCardComponent,
  ],
})
export class DraftSidebarComponent {
  protected readonly store = inject(DraftStore);
  protected readonly appStore = inject(AppStore);
  protected readonly aiSettings = inject(AiSettingsStore);
  protected readonly aiStore = inject(AiAssistantStore);
  protected readonly isAiDesktop = injectIsAiDesktop();
  protected readonly adpDeltaLabel = adpDeltaLabel;
  protected readonly adpDeltaTone = adpDeltaTone;
  protected readonly draftNameLabel = getSleeperDraftNameLabel;
  protected readonly draftStatusLabel = getSleeperDraftStatusLabel;
  protected readonly draftTypeLabel = getSleeperDraftTypeLabel;

  protected rankBefore(position: string): number | null {
    return (
      this.store.smartNeeds().beforeDraft.find((n) => n.position === position)?.leagueRank ?? null
    );
  }

  protected readonly ordinal = ordinal;

  protected smartNeedTitle(need: PositionNeed): string {
    const verdict = need.isNeed ? "bottom half of the league → need" : "top half of the league";
    return `${need.position}: ${ordinal(need.leagueRank)} of ${need.teams} by starter + backup value (${verdict})`;
  }

  protected range(n: number): number[] {
    return Array.from({ length: n }, (_, i) => i);
  }

  protected draftScoringLabel(draft: SleeperDraft): string {
    return getSleeperDraftScoringLabel(draft, this.draftLeague(draft));
  }

  protected draftSetting(draft: SleeperDraft, key: string): string {
    const raw = draft.settings?.[key];
    if (raw === undefined || raw === null || raw === "") return "-";
    return String(raw);
  }

  protected draftStartLabel(draft: SleeperDraft): string {
    if (!draft.start_time) return "-";
    return new Date(draft.start_time).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  protected userDraftPositionLabel(draft: SleeperDraft): string {
    return this.userDraftPosition(draft)?.label ?? "-";
  }

  protected userDraftSlotLabel(draft: SleeperDraft): string {
    const position = this.userDraftPosition(draft);
    return position === null ? "-" : String(position.slot);
  }

  private draftLeague(draft: SleeperDraft) {
    const selectedLeague = this.appStore.selectedLeague();
    if (!selectedLeague) return null;
    if (!draft.league_id || draft.league_id === selectedLeague.league_id) return selectedLeague;
    return null;
  }

  private userDraftPosition(draft: SleeperDraft): SleeperUserDraftPosition | null {
    return getSleeperUserDraftPosition(draft, this.appStore.user()?.user_id);
  }
}
