import { BreakpointObserver } from "@angular/cdk/layout";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  Injector,
  OnDestroy,
  signal,
} from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent } from "@/shared/components/button";
import {
  SegmentedControlComponent,
  type SegmentedOption,
} from "@/shared/components/segmented-control";
import { ZardSheetService } from "@/shared/components/sheet";
import { ZardSpinnerComponent } from "@/shared/components/spinner";
import { AiSettingsStore } from "../../core/services/ai/ai-settings.store";
import { PlayerCatalogService } from "../../core/services/player-catalog.service";
import { AppStore } from "../../core/state/app.store";
import { NewsFollowStore } from "../../core/state/news-follow.store";
import { NewsStore } from "../../core/state/news.store";
import { relativeTime } from "../../core/utils/news.util";
import { openAiSettingsDialog } from "../../shared/components/ai-settings-dialog";
import { ErrorStateComponent } from "../../shared/components/error-state";
import { NewsCardComponent } from "../../shared/components/news-card/news-card.component";
import { PageHeaderComponent } from "../../shared/components/page-header";
import { PlayerNewsLauncherService } from "../../shared/components/player-news";
import { AiMessageTextComponent } from "../draft/ai-assistant/ai-message-text.component";
import { FollowingSheetComponent } from "./following-sheet.component";
import { NewsSummaryStore } from "./news-summary.store";

type FeedScope = "mine" | "all";
type FeedFilter = "all" | "players" | "teams";

interface TrendingRow {
  id: string;
  name: string;
  position: string;
  team: string | null;
  count: number;
  followed: boolean;
}

const TRENDING_TOP = 10;

@Component({
  selector: "app-news",
  templateUrl: "./news.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [NewsSummaryStore],
  imports: [
    NgIcon,
    ZardButtonComponent,
    ZardSpinnerComponent,
    SegmentedControlComponent,
    ErrorStateComponent,
    PageHeaderComponent,
    NewsCardComponent,
    AiMessageTextComponent,
  ],
})
export class NewsComponent implements OnDestroy {
  protected readonly news = inject(NewsStore);
  protected readonly follow = inject(NewsFollowStore);
  protected readonly appStore = inject(AppStore);
  protected readonly summary = inject(NewsSummaryStore);
  protected readonly aiSettings = inject(AiSettingsStore);
  private readonly catalog = inject(PlayerCatalogService);
  private readonly launcher = inject(PlayerNewsLauncherService);
  private readonly sheet = inject(ZardSheetService);
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly injector = inject(Injector);

  /** Unread boundary captured on entry, so "new" dots survive while reading. */
  protected readonly seenAtEntry = this.news.lastSeenAt();

  protected readonly scope = signal<FeedScope>("mine");
  protected readonly filter = signal<FeedFilter>("all");

  protected readonly scopeOptions: SegmentedOption<FeedScope>[] = [
    { value: "mine", label: "My feed", icon: "lucideStar" },
    { value: "all", label: "All", icon: "lucideNewspaper" },
  ];
  protected readonly filterOptions: SegmentedOption<FeedFilter>[] = [
    { value: "all", label: "All" },
    { value: "players", label: "Players" },
    { value: "teams", label: "Teams" },
  ];

  protected readonly visibleItems = computed(() => {
    const base = this.scope() === "mine" ? this.news.relevantItems() : this.news.items();
    const players = this.follow.followedPlayerIds();
    const teams = this.follow.followedTeams();
    const mine = this.scope() === "mine";
    switch (this.filter()) {
      case "players":
        return base.filter((i) =>
          mine ? i.playerIds.some((id) => players.has(id)) : i.playerIds.length > 0,
        );
      case "teams":
        return base.filter((i) => (mine ? i.teams.some((t) => teams.has(t)) : i.teams.length > 0));
      default:
        return base;
    }
  });

  protected readonly updatedLabel = computed(() => {
    const at = this.news.lastRefreshAt();
    if (at === null) return "Not updated yet";
    const rel = relativeTime(at, this.news.now());
    return rel === "now" ? "Updated just now" : `Updated ${rel} ago`;
  });

  protected readonly followSummary = computed(
    () =>
      `${this.follow.followedPlayerIds().size} players · ${this.follow.starredTeams().length} ${this.follow.starredTeams().length === 1 ? "team" : "teams"}`,
  );

  private trendingRows(kind: "add" | "drop"): TrendingRow[] {
    const entries = kind === "add" ? this.news.trendingAdds() : this.news.trendingDrops();
    const followed = this.follow.followedPlayerIds();
    const rows = entries.map((e) => {
      const info = this.catalog.info(e.player_id);
      return {
        id: e.player_id,
        name: info.name,
        position: info.position,
        team: info.team,
        count: e.count,
        followed: followed.has(e.player_id),
      };
    });
    return [
      ...rows.filter((r) => r.followed),
      ...rows.filter((r) => !r.followed).slice(0, TRENDING_TOP),
    ];
  }

  protected readonly trendingAdds = computed(() => this.trendingRows("add"));
  protected readonly trendingDrops = computed(() => this.trendingRows("drop"));

  protected readonly summaryIds = computed(() => this.summary.contextIds());
  protected readonly positionById = computed(
    () => new Map(this.summary.contextIds().map((id) => [id, this.catalog.info(id).position])),
  );

  ngOnDestroy(): void {
    this.news.markAllSeen();
  }

  protected isNew(published: number): boolean {
    return this.seenAtEntry !== null && published > this.seenAtEntry;
  }

  protected refresh(): void {
    void this.news.refresh({ players: true });
  }

  protected openPlayer(playerId: string): void {
    void this.launcher.open(playerId);
  }

  protected openFollowing(): void {
    const mobile = this.breakpoints.isMatched("(max-width: 767px)");
    this.sheet.create({
      zContent: FollowingSheetComponent,
      zSide: mobile ? "bottom" : "right",
      zHeight: mobile ? "88vh" : undefined,
      zWidth: mobile ? undefined : "min(480px, 100vw)",
      zHideFooter: true,
      zClosable: false,
    });
  }

  protected openAiSettings(): void {
    void openAiSettingsDialog(this.injector);
  }

  protected formatCount(n: number): string {
    return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  }
}
