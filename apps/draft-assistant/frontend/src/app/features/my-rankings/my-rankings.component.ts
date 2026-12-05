import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDragPreview,
  CdkDropList,
} from "@angular/cdk/drag-drop";
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  signal,
  untracked,
} from "@angular/core";
import { FormsModule } from "@angular/forms";
import { NgIcon, provideIcons } from "@ng-icons/core";
import {
  lucideBan,
  lucideChevronUp,
  lucideDownload,
  lucideGripVertical,
  lucideSeparatorHorizontal,
  lucideStickyNote,
  lucideUpload,
} from "@ng-icons/lucide";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardDialogImports } from "@/shared/components/dialog";
import { ZardInputComponent } from "@/shared/components/input";
import { ZardInputGroupImports } from "@/shared/components/input-group";
import { SegmentedControlComponent, SegmentedOption } from "@/shared/components/segmented-control";
import { ZardSwitchComponent } from "@/shared/components/switch";
import { AppStore } from "../../core/state/app.store";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { LoadingStateComponent } from "../../shared/components/loading-state";
import { PageHeaderComponent } from "../../shared/components/page-header";
import { getTierColorClass } from "../../shared/pipes/tier-color.pipe";
import type { DraftMode } from "../draft/config/mode-weights";
import { MyRankingsRepository } from "./my-rankings.repository";
import { MyRankingsPosition, MyRankingsStore, MyRankingViewRow } from "./my-rankings.store";
import { boardLabel, exportFileName, MY_RANKING_NOTE_MAX, parseImport } from "./my-rankings.util";

interface PendingConfirm {
  title: string;
  message: string;
  confirmLabel: string;
  action: () => void;
}

@Component({
  selector: "app-my-rankings",
  templateUrl: "./my-rankings.component.html",
  styleUrl: "./my-rankings.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [MyRankingsStore],
  // Page-only icons are registered here (not in app-icons.ts) so they stay in
  // this lazy chunk instead of the initial bundle.
  viewProviders: [
    provideIcons({
      lucideBan,
      lucideChevronUp,
      lucideDownload,
      lucideGripVertical,
      lucideSeparatorHorizontal,
      lucideStickyNote,
      lucideUpload,
    }),
  ],
  imports: [
    CdkDropList,
    CdkDrag,
    CdkDragHandle,
    CdkDragPreview,
    FormsModule,
    NgIcon,
    ZardButtonComponent,
    ZardDialogImports,
    ZardInputComponent,
    ZardInputGroupImports,
    ZardSwitchComponent,
    SegmentedControlComponent,
    ErrorStateComponent,
    LoadingStateComponent,
    PageHeaderComponent,
  ],
})
export class MyRankingsComponent {
  protected readonly store = inject(MyRankingsStore);
  protected readonly repo = inject(MyRankingsRepository);
  private readonly appStore = inject(AppStore);

  protected readonly positions: MyRankingsPosition[] = ["QB", "RB", "WR", "TE"];
  protected readonly noteMax = MY_RANKING_NOTE_MAX;
  protected readonly modeOptions: SegmentedOption<DraftMode>[] = [
    { value: "startup", label: "Startup" },
    { value: "rookie", label: "Rookie" },
    { value: "redraft", label: "Redraft" },
  ];
  protected readonly formatOptions: SegmentedOption<boolean>[] = [
    { value: false, label: "1QB" },
    { value: true, label: "Superflex" },
  ];

  protected readonly editingNoteId = signal<string | null>(null);
  protected readonly confirmOpen = signal(false);
  protected readonly pendingConfirm = signal<PendingConfirm | null>(null);
  protected readonly importError = signal<string | null>(null);

  constructor() {
    // Default board follows the selected league (REQ-MR-02).
    effect(() => {
      this.appStore.selectedLeague();
      untracked(() => this.store.initFromLeague());
    });
  }

  protected boardLabel(): string {
    return boardLabel(this.store.boardKey());
  }

  protected setMode(mode: DraftMode): void {
    this.store.selectBoard({ mode, superflex: this.store.superflex() });
  }

  protected setFormat(superflex: boolean): void {
    this.store.selectBoard({ mode: this.store.mode(), superflex });
  }

  protected tierClass(row: MyRankingViewRow): string {
    return getTierColorClass(row.tier);
  }

  protected trackRow(_: number, row: MyRankingViewRow): string {
    return row.entry.playerId;
  }

  protected onDrop(event: CdkDragDrop<MyRankingViewRow[]>): void {
    if (event.previousIndex === event.currentIndex) return;
    this.store.dropInView(event.previousIndex, event.currentIndex);
  }

  protected onRankInput(row: MyRankingViewRow, input: HTMLInputElement): void {
    const rank = Number(input.value);
    if (Number.isFinite(rank) && rank >= 1 && rank !== row.rank) {
      this.store.moveToRank(row.entry.playerId, rank);
    }
    input.value = "";
  }

  protected toggleNote(playerId: string): void {
    this.editingNoteId.update((id) => (id === playerId ? null : playerId));
  }

  protected saveNote(playerId: string, value: string): void {
    this.store.setNote(playerId, value);
    this.editingNoteId.set(null);
  }

  protected startFromConsensus(): void {
    this.store.startFromConsensus();
  }

  protected confirmReset(): void {
    this.askConfirm({
      title: "Reset to consensus?",
      message: `This replaces your ${this.boardLabel()} order, tiers, notes and avoid flags with the current consensus ranking.`,
      confirmLabel: "Reset",
      action: () => this.store.startFromConsensus(),
    });
  }

  protected exportBoard(): void {
    const board = this.store.board();
    if (!board) return;
    const blob = new Blob([JSON.stringify(board, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = exportFileName(board);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  protected async importFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    this.importError.set(null);
    const result = parseImport(await file.text());
    if (!result.ok) {
      this.importError.set(`Import failed: ${result.error}`);
      return;
    }
    const board = result.board;
    if (this.store.hasStoredBoard(board)) {
      this.askConfirm({
        title: `Replace ${boardLabel(board)}?`,
        message: `The file holds ${board.entries.length} players for ${boardLabel(board)}. Your existing board for that mode and format will be replaced.`,
        confirmLabel: "Replace",
        action: () => this.store.importBoard(board),
      });
    } else {
      this.store.importBoard(board);
    }
  }

  protected runConfirm(): void {
    this.pendingConfirm()?.action();
    this.confirmOpen.set(false);
  }

  private askConfirm(confirm: PendingConfirm): void {
    this.pendingConfirm.set(confirm);
    this.confirmOpen.set(true);
  }
}
