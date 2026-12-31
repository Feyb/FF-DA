import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  linkedSignal,
  signal,
  untracked,
} from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardCardComponent } from "@/shared/components/card";
import { ZardDialogComponent } from "@/shared/components/dialog";
import { ZardSheetComponent } from "@/shared/components/sheet";
import { SleeperDraft } from "../../core/models";
import { AppStore } from "../../core/state/app.store";
import { DraftSourceMode, DraftStore } from "./draft.store";
import { DraftBoardGridComponent } from "./draft-board-grid/draft-board-grid.component";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { DraftControlsCardComponent } from "./draft-controls-card/draft-controls-card.component";
import { BestAvailableCardComponent } from "./best-available-card/best-available-card.component";
import { DraftPlayerListComponent } from "./draft-player-list/draft-player-list.component";
import { DraftTierAlertsComponent } from "./draft-tier-alerts/draft-tier-alerts.component";
import { DraftSidebarComponent } from "./draft-sidebar/draft-sidebar.component";
import { PlayerDetailDrawerComponent } from "./player-detail-drawer/player-detail-drawer.component";
import { CompareBarComponent } from "../compare/compare-bar/compare-bar.component";
import { ComparePlayerSnapshot, toCompareSnapshot } from "../compare/compare.util";
import { getSleeperDraftTypeLabel } from "../../core/adapters/sleeper/sleeper-draft.util";
import { AiSettingsStore } from "../../core/services/ai/ai-settings.store";
import { AiAssistantStore } from "./ai-assistant/ai-assistant.store";
import { AiAssistantSheetComponent } from "./ai-assistant/ai-assistant-sheet.component";
import { DraftReportComponent } from "./draft-report/draft-report.component";
import { injectIsAiDesktop } from "./ai-assistant/ai-layout.util";
import { isDraftReportAvailable } from "./draft-report/draft-grade.util";
import { openPicksBefore } from "./utils/pick-order.util";
import { draftTeamsCount } from "./draft-report/draft-report-input.util";

@Component({
  selector: "app-draft",
  templateUrl: "./draft.component.html",
  styleUrl: "./draft.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DraftStore, AiAssistantStore],
  imports: [
    NgIcon,
    ZardButtonComponent,
    ZardCardComponent,
    ZardDialogComponent,
    ZardSheetComponent,
    AiAssistantSheetComponent,
    DraftReportComponent,
    DraftBoardGridComponent,
    LoadingStateComponent,
    ErrorStateComponent,
    DraftControlsCardComponent,
    BestAvailableCardComponent,
    DraftPlayerListComponent,
    DraftTierAlertsComponent,
    DraftSidebarComponent,
    PlayerDetailDrawerComponent,
    CompareBarComponent,
  ],
})
export class DraftComponent {
  protected readonly store = inject(DraftStore);

  /** Fresh draft data (incl. WCS + EffScore) for the Compare view (REQ-PC-02). */
  protected readonly compareSnapshotFor = (playerId: string): ComparePlayerSnapshot | null => {
    const row = this.store.enrichedRows().find((r) => r.playerId === playerId);
    if (!row) return null;
    return toCompareSnapshot(row, {
      effScore: this.store.effScoreByPlayer().get(playerId) ?? null,
    });
  };
  protected readonly appStore = inject(AppStore);
  protected readonly aiSettings = inject(AiSettingsStore);
  protected readonly aiStore = inject(AiAssistantStore);
  protected readonly isAiDesktop = injectIsAiDesktop();
  /**
   * Mobile AI Assistant bottom sheet (declared in the template so it shares DraftStore).
   * Resets to closed whenever the layout switches to desktop or AI becomes unconfigured.
   */
  protected readonly aiSheetOpen = linkedSignal({
    source: () => this.isAiDesktop() || !this.aiSettings.isConfigured(),
    computation: () => false,
  });
  /**
   * Keeps the sheet content alive until its close animation ends. Linked to the same source
   * because the sheet is removed (no zAfterClose) when the layout switches to desktop.
   */
  protected readonly aiSheetRendered = linkedSignal({
    source: () => this.isAiDesktop() || !this.aiSettings.isConfigured(),
    computation: () => false,
  });
  /** Full-screen Draft report dialog; its content is @defer-loaded (REQ-DG-10). */
  protected readonly draftReportOpen = signal(false);
  /** Report content exists only while the dialog is shown (incl. its close animation). */
  protected readonly draftReportRendered = signal(false);

  /** Draft report: enabled after one full round (REQ-DG-01). */
  protected readonly draftReportAvailable = computed(() =>
    isDraftReportAvailable(
      this.store.picks().filter((p) => !!p.player_id).length,
      draftTeamsCount(this.store.selectedDraft()),
    ),
  );
  protected readonly draftComplete = computed(
    () => (this.store.selectedDraft()?.status ?? "").toLowerCase() === "complete",
  );

  protected readonly activeSourceMode = computed<DraftSourceMode>(
    () => this.store.draftSource() ?? "league",
  );
  protected readonly sourceLabel = computed<string>(() =>
    this.activeSourceMode() === "direct" ? "Direct URL" : "League Draft",
  );

  constructor() {
    // "Why this pick?" (or any openPanel call) opens the bottom sheet on mobile.
    let lastSeq = this.aiStore.openRequestSeq();
    effect(() => {
      const seq = this.aiStore.openRequestSeq();
      if (seq === lastSeq) return;
      lastSeq = seq;
      if (!untracked(this.isAiDesktop)) untracked(() => this.openAiSheet());
    });
  }

  protected openAiSheet(): void {
    this.aiSheetRendered.set(true);
    this.aiSheetOpen.set(true);
  }

  protected picksUntilMyTurnLabel(): string {
    const nextPick = this.store.userNextPickNumber();
    if (this.store.isUserOnClock()) return "Your pick now!";
    if (!nextPick) return "";
    const picks = openPicksBefore(this.store.picks(), nextPick).length;
    if (picks === 1) return "1 pick until your turn";
    return `${picks} picks until your turn`;
  }

  protected draftSetting(draft: SleeperDraft, key: string): string {
    const raw = draft.settings?.[key];
    if (raw === undefined || raw === null || raw === "") return "-";
    return String(raw);
  }

  protected draftTypeLabel(draft: SleeperDraft): string {
    return getSleeperDraftTypeLabel(draft);
  }

  protected retryLoad(): void {
    this.store.retry();
  }

  protected openDraftReport(): void {
    this.draftReportRendered.set(true);
    this.draftReportOpen.set(true);
  }
}
