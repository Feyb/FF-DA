import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  OnInit,
  signal,
} from "@angular/core";
import { CommonModule, DatePipe } from "@angular/common";
import { FormsModule } from "@angular/forms";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardDropdownImports } from "@/shared/components/dropdown";
import { ZardInputComponent } from "@/shared/components/input";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { NgIcon } from "@ng-icons/core";
import {
  extractSleeperDraftId,
  getSleeperDraftNameLabel,
  getSleeperDraftPresentation,
  getSleeperDraftScoringLabel,
  getSleeperDraftStatusLabel,
  getSleeperDraftTypeLabel,
  getSleeperUserDraftPosition,
  SleeperUserDraftPosition,
} from "../../../core/adapters/sleeper/sleeper-draft.util";
import { SleeperDraft } from "../../../core/models";
import { AppStore } from "../../../core/state/app.store";
import {
  DRAFT_MODE_LABELS,
  DraftMode,
  DraftPositionFilter,
  DraftSortSource,
  DraftSourceMode,
  DraftStore,
  DraftValueSource,
} from "../draft.store";
import { TierSource } from "../../../core/models";
import { StorageService } from "../../../core/services/storage.service";
import { MyRankingsDraftToggleComponent } from "../../my-rankings/my-rankings-draft-toggle.component";

interface DraftOptionView {
  draft: SleeperDraft;
  draftId: string;
  title: string;
  subtitle: string;
  meta: string[];
}

interface SavedDirectUrlView {
  draftId: string;
  title: string;
  subtitle: string;
  meta: string[];
}

@Component({
  selector: "app-draft-controls-card",
  host: { class: "block" },
  templateUrl: "./draft-controls-card.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    DatePipe,
    FormsModule,
    NgIcon,
    ZardButtonComponent,
    ZardDropdownImports,
    ZardInputComponent,
    ZardNativeSelectDirective,
    MyRankingsDraftToggleComponent,
  ],
})
export class DraftControlsCardComponent implements OnInit {
  protected readonly store = inject(DraftStore);
  protected readonly appStore = inject(AppStore);
  private readonly storage = inject(StorageService);

  protected mockDraftUrl = "";
  protected mockDraftUrlError: string | null = null;
  protected readonly savedDirectUrls = signal<Array<{ url: string; draftId: string }>>([]);
  private readonly directUrlStorageKey = "draft-assistant:direct-urls";

  protected readonly sourceModes: DraftSourceMode[] = ["league", "direct"];
  protected readonly draftModes: Array<{ value: DraftMode; label: string }> = (
    Object.entries(DRAFT_MODE_LABELS) as Array<[DraftMode, string]>
  ).map(([value, label]) => ({ value, label }));
  protected readonly positions: DraftPositionFilter[] = ["QB", "RB", "WR", "TE"];
  protected readonly tierSources: Array<{ value: TierSource; label: string }> = [
    { value: "flock", label: "Flock" },
    { value: "average", label: "Avg KTC+Flock" },
    { value: "ktc", label: "KTC" },
  ];
  protected readonly valueSources: Array<{
    value: DraftValueSource;
    label: string;
  }> = [
    { value: "ktcValue", label: "KTC value" },
    { value: "averageRank", label: "Flock rank" },
  ];
  protected readonly sortSources: Array<{
    value: DraftSortSource;
    label: string;
  }> = [
    { value: "weightedComposite", label: "Draft ranking" },
    { value: "combinedTier", label: "Combined Tier" },
    { value: "ktcRank", label: "KTC Rank" },
    { value: "flockRank", label: "Flock Rank" },
    { value: "sleeperRank", label: "Sleeper Rank" },
    { value: "combinedPositionalTier", label: "Comb. pos tier" },
    { value: "adpDelta", label: "ADP value Δ" },
    { value: "valueGap", label: "Value Gap" },
  ];

  protected readonly activeSourceMode = computed<DraftSourceMode>(
    () => this.store.draftSource() ?? "league",
  );
  protected readonly savedDirectDraftIds = computed(
    () => new Set(this.savedDirectUrls().map((item) => item.draftId)),
  );
  protected readonly leagueDraftOptions = computed(() =>
    this.store
      .drafts()
      .filter((draft) => !this.savedDirectDraftIds().has(draft.draft_id))
      .map((draft) => this.buildLeagueDraftOption(draft)),
  );
  protected readonly savedDirectUrlOptions = computed(() =>
    this.savedDirectUrls().map((item) => this.buildSavedDirectUrlOption(item)),
  );

  protected readonly selectedDraftTitle = computed(() => {
    const id = this.store.selectedDraftId();
    const option = [...this.leagueDraftOptions(), ...this.savedDirectUrlOptions()].find(
      (o) => o.draftId === id,
    );
    return option?.title ?? "Select draft";
  });

  ngOnInit(): void {
    this.loadSavedDirectUrls();
  }

  protected loadSavedDirectUrls(): void {
    const parsed = this.storage.getItem<Array<{ url: string; draftId: string }>>(
      this.directUrlStorageKey,
    );
    this.savedDirectUrls.set(Array.isArray(parsed) ? parsed : []);
  }

  protected saveDirectUrl(url: string, draftId: string): void {
    const current = this.savedDirectUrls();
    const exists = current.some((item) => item.draftId === draftId);
    if (!exists) {
      const updated = [{ url, draftId }, ...current];
      this.savedDirectUrls.set(updated);
      this.storage.setItem(this.directUrlStorageKey, updated);
    }
  }

  protected clearSavedUrls(): void {
    this.savedDirectUrls.set([]);
    this.storage.removeItem(this.directUrlStorageKey);
  }

  protected loadMockDraftUrl(): void {
    const value = this.mockDraftUrl.trim();
    if (!value) {
      this.mockDraftUrlError = "Enter a Sleeper draft URL or draft id.";
      return;
    }

    const draftId = extractSleeperDraftId(value);
    if (!draftId) {
      this.mockDraftUrlError =
        "Could not parse draft id. Use a URL like sleeper.com/draft/nfl/<id>.";
      return;
    }

    this.mockDraftUrlError = null;
    const rookieHint = /rookie/i.test(value);
    this.saveDirectUrl(value, draftId);
    void this.store.selectDraft(draftId, { rookieHint, source: "direct" });
  }

  protected onDraftChange(value: string | null | undefined): void {
    const draftId = String(value ?? "");
    if (!draftId) return;
    void this.store.selectDraft(draftId, { source: this.activeSourceMode() });
  }

  protected onSourceModeChange(mode: DraftSourceMode): void {
    this.mockDraftUrlError = null;
    if (this.activeSourceMode() === mode) return;

    this.store.setDraftSource(mode);

    if (mode === "league") {
      if (!this.appStore.selectedLeague()) return;

      const [firstLeagueDraft] = this.leagueDraftOptions();
      if (firstLeagueDraft) {
        void this.store.selectDraft(firstLeagueDraft.draftId, {
          source: "league",
        });
      } else {
        void this.store.loadForSelectedLeague();
      }
      return;
    }

    const [firstDirectDraft] = this.savedDirectUrlOptions();
    if (firstDirectDraft) {
      void this.store.selectDraft(firstDirectDraft.draftId, {
        source: "direct",
      });
    }
  }

  protected togglePosition(position: DraftPositionFilter): void {
    this.store.togglePosition(position);
  }

  protected refreshDraft(): void {
    void this.store.refreshNow();
  }

  protected resetSession(): void {
    this.store.resetSession();
  }

  protected draftTypeLabel(draft: SleeperDraft): string {
    return getSleeperDraftTypeLabel(draft);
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

  protected draftNameLabel(draft: SleeperDraft): string {
    return getSleeperDraftNameLabel(draft);
  }

  protected draftScoringLabel(draft: SleeperDraft): string {
    return getSleeperDraftScoringLabel(draft, this.draftLeague(draft));
  }

  protected draftStatusLabel(draft: SleeperDraft): string {
    return getSleeperDraftStatusLabel(draft);
  }

  protected draftOptionStatusClass(draft: SleeperDraft): string {
    switch (draft.status?.toLowerCase()) {
      case "drafting":
        return "bg-success-soft-bg text-success-strong";
      case "pre_draft":
      case "scheduled":
        return "bg-caution-bg text-caution-fg-strong";
      case "complete":
        return "bg-surface-muted text-ink-muted";
      default:
        return "bg-line-subtle text-ink-secondary";
    }
  }

  protected draftOptionTrackBy(option: DraftOptionView | SavedDirectUrlView): string {
    return option.draftId;
  }

  private buildLeagueDraftOption(draft: SleeperDraft): DraftOptionView {
    const presentation = getSleeperDraftPresentation(draft, this.draftLeague(draft));
    const teams = this.draftSetting(draft, "teams");
    const rounds = this.draftSetting(draft, "rounds");
    const userPosition = this.userDraftPosition(draft);
    const startTime = draft.start_time ? this.draftStartLabel(draft) : null;

    const meta = [presentation.scoring, `${teams} teams`, `${rounds} rounds`];
    if (userPosition !== null) meta.push(`Pick ${userPosition.label}`);
    if (startTime) meta.push(startTime);

    return {
      draft,
      draftId: draft.draft_id,
      title: presentation.name,
      subtitle: `${presentation.type} • ${presentation.status}`,
      meta,
    };
  }

  private buildSavedDirectUrlOption(item: { url: string; draftId: string }): SavedDirectUrlView {
    const loadedDraft =
      this.store.drafts().find((draft) => draft.draft_id === item.draftId) ?? null;
    if (loadedDraft) {
      const presentation = getSleeperDraftPresentation(loadedDraft, this.draftLeague(loadedDraft));
      const userPosition = this.userDraftPosition(loadedDraft);
      const meta = [presentation.scoring];
      if (userPosition !== null) meta.push(`Pick ${userPosition.label}`);
      return {
        draftId: item.draftId,
        title: presentation.name,
        subtitle: `${presentation.type} • ${presentation.status}`,
        meta,
      };
    }

    let title = item.url;
    try {
      const parsedUrl = new URL(item.url);
      title = `${parsedUrl.hostname}${parsedUrl.pathname}`;
    } catch {
      title = item.url;
    }

    return {
      draftId: item.draftId,
      title,
      subtitle: `Draft ID: ${item.draftId}`,
      meta: [],
    };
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
