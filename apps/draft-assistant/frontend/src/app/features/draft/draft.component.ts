import {
  ChangeDetectionStrategy,
  Component,
  Injector,
  ViewContainerRef,
  computed,
  effect,
  inject,
  untracked,
} from "@angular/core";
import { MatBottomSheet, MatBottomSheetRef } from "@angular/material/bottom-sheet";
import { MatButtonModule } from "@angular/material/button";
import { MatCardModule } from "@angular/material/card";
import { MatIconModule } from "@angular/material/icon";
import { MatProgressSpinnerModule } from "@angular/material/progress-spinner";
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
import { injectIsAiDesktop } from "./ai-assistant/ai-layout.util";
import { isDraftReportAvailable } from "./draft-report/draft-grade.util";
import { draftTeamsCount } from "./draft-report/draft-report-input.util";

@Component({
  selector: "app-draft",
  templateUrl: "./draft.component.html",
  styleUrl: "./draft.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DraftStore, AiAssistantStore],
  imports: [
    MatButtonModule,
    MatCardModule,
    MatIconModule,
    MatProgressSpinnerModule,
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
  private readonly bottomSheet = inject(MatBottomSheet);
  private readonly viewContainerRef = inject(ViewContainerRef);
  private sheetRef: MatBottomSheetRef<AiAssistantSheetComponent> | null = null;
  private readonly injector = inject(Injector);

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

    // Close the sheet when switching to the desktop layout or when AI gets unconfigured.
    effect(() => {
      if (this.isAiDesktop() || !this.aiSettings.isConfigured()) this.sheetRef?.dismiss();
    });
  }

  protected openAiSheet(): void {
    if (this.sheetRef) return;
    this.sheetRef = this.bottomSheet.open(AiAssistantSheetComponent, {
      viewContainerRef: this.viewContainerRef,
      panelClass: "ai-assistant-sheet",
      ariaLabel: "AI Assistant",
    });
    this.sheetRef.afterDismissed().subscribe(() => {
      this.sheetRef = null;
    });
  }

  protected picksUntilMyTurnLabel(): string {
    const nextPick = this.store.userNextPickNumber();
    if (!nextPick) return "";
    const currentPick = this.store.picks().length + 1;
    const picks = nextPick - currentPick;
    if (picks === 0) return "Your pick now!";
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

  /** Lazy-loads MatDialog + the report so neither lands in the Draft chunk (REQ-DG-10). */
  protected async openDraftReport(): Promise<void> {
    const [{ MatDialog }, { DraftReportComponent }] = await Promise.all([
      import("@angular/material/dialog"),
      import("./draft-report/draft-report.component"),
    ]);
    this.injector.get(MatDialog).open(DraftReportComponent, {
      injector: this.injector,
      width: "100vw",
      maxWidth: "100vw",
      height: "100dvh",
      maxHeight: "100dvh",
      autoFocus: "dialog",
      ariaLabelledBy: "draft-report-title",
    });
  }
}
