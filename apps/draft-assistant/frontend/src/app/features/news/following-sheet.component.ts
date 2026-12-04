import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardSwitchComponent } from "@/shared/components/switch";
import { ZardTooltipImports } from "@/shared/components/tooltip";
import { injectOverlayClose } from "@/shared/overlay-close";
import { NFL_TEAMS } from "../../core/constants/espn-teams";
import {
  CatalogPlayerInfo,
  PlayerCatalogService,
} from "../../core/services/player-catalog.service";
import { NewsFollowStore } from "../../core/state/news-follow.store";

const POSITION_ORDER = ["QB", "RB", "WR", "TE", "K", "DEF"];

interface RosterRow extends CatalogPlayerInfo {
  leagues: string[];
  followed: boolean;
}

/** Manage what the News feed follows: rostered players (switches), starred players, teams. */
@Component({
  selector: "app-following-sheet",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgIcon, ZardButtonComponent, ZardSwitchComponent, ZardTooltipImports],
  host: { class: "flex h-full min-h-0 flex-col" },
  template: `
    <header class="flex items-start gap-3 border-b border-border px-4 pt-4 pb-3">
      <div class="min-w-0 flex-1">
        <h2 class="text-base font-semibold">Following</h2>
        <p class="text-xs text-muted-foreground">
          {{ follow.followedPlayerIds().size }} players · {{ follow.leagues().length }}
          {{ follow.leagues().length === 1 ? "league" : "leagues" }} ·
          {{ follow.starredTeams().length }}
          {{ follow.starredTeams().length === 1 ? "team" : "teams" }}
        </p>
      </div>
      <button z-button zType="ghost" zSize="icon-sm" type="button" aria-label="Close" (click)="close()">
        <ng-icon name="lucideX" />
      </button>
    </header>

    <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
      <!-- Leagues -->
      @if (follow.leagues().length > 0) {
        <section class="flex flex-col gap-2" aria-label="Leagues">
          <h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Your leagues
          </h3>
          @for (league of leagueRows(); track league.id) {
            <div class="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
              <div class="min-w-0">
                <p class="truncate text-sm font-medium">{{ league.name }}</p>
                <p class="text-xs text-muted-foreground">
                  {{ league.followed }} / {{ league.total }} players followed
                </p>
              </div>
              @if (league.followed === 0) {
                <button z-button zType="outline" zSize="sm" type="button" (click)="follow.includeLeague(league.id)">
                  Include all
                </button>
              } @else {
                <button z-button zType="ghost" zSize="sm" type="button" (click)="follow.excludeLeague(league.id)">
                  Exclude all
                </button>
              }
            </div>
          }
        </section>
      }

      <!-- Rostered players -->
      <section class="flex flex-col gap-2" aria-label="My players">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            My players
          </h3>
          @if (follow.excluded().length > 0) {
            <button z-button zType="link" zSize="xs" type="button" (click)="follow.includeAll()">
              Follow all again
            </button>
          }
        </div>
        @if (follow.rosterStatus() === "loading") {
          <p class="text-sm text-muted-foreground">Loading your rosters…</p>
        } @else if (follow.auto().length === 0) {
          <p class="text-sm text-muted-foreground">
            No rostered players found. Link your Sleeper account on Home to follow your rosters
            automatically.
          </p>
        } @else {
          @for (group of rosterGroups(); track group.position) {
            <div class="flex flex-col">
              <p class="px-1 pt-1 pb-0.5 text-[0.7rem] font-semibold text-muted-foreground">
                {{ group.position || "Other" }} · {{ group.rows.length }}
              </p>
              @for (row of group.rows; track row.id) {
                <div class="flex items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/50">
                  <span
                    class="min-w-0 flex-1 truncate text-sm"
                    [class.text-muted-foreground]="!row.followed"
                    >{{ row.name }}
                    <span class="text-xs text-muted-foreground">{{ row.team ?? "FA" }}</span></span
                  >
                  <span
                    class="shrink-0 rounded-full border border-border px-1.5 py-0.5 text-[0.65rem] font-medium text-muted-foreground"
                    [zTooltip]="row.leagues.join(', ')"
                    >{{ row.leagues.length === 1 ? row.leagues[0] : row.leagues.length + " leagues" }}</span
                  >
                  <z-switch
                    zSize="sm"
                    [zChecked]="row.followed"
                    (zCheckedChange)="follow.setPlayerFollowed(row.id, $event)"
                    ><span class="sr-only">Follow {{ row.name }}</span></z-switch
                  >
                </div>
              }
            </div>
          }
        }
      </section>

      <!-- Starred players -->
      <section class="flex flex-col gap-2" aria-label="Starred players">
        <h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          Other players
        </h3>
        <div class="relative">
          <ng-icon
            name="lucideSearch"
            class="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            class="h-8 w-full rounded-lg border border-border bg-background ps-8 pe-2 text-sm outline-none focus:border-primary"
            placeholder="Search a player to follow…"
            aria-label="Search a player to follow"
            [value]="query()"
            (input)="query.set($any($event.target).value)"
          />
        </div>
        @if (matches().length > 0) {
          <ul class="flex flex-col rounded-lg border border-border">
            @for (m of matches(); track m.id) {
              <li class="flex items-center gap-2 px-3 py-1.5 not-last:border-b not-last:border-border">
                <span class="min-w-0 flex-1 truncate text-sm"
                  >{{ m.name }}
                  <span class="text-xs text-muted-foreground">{{ m.position }} · {{ m.team }}</span></span
                >
                <button
                  z-button
                  zSize="xs"
                  type="button"
                  [zType]="follow.followedPlayerIds().has(m.id) ? 'secondary' : 'default'"
                  (click)="follow.togglePlayer(m.id)"
                >
                  {{ follow.followedPlayerIds().has(m.id) ? "Following" : "Follow" }}
                </button>
              </li>
            }
          </ul>
        }
        @if (starredRows().length > 0) {
          <div class="flex flex-wrap gap-1.5">
            @for (p of starredRows(); track p.id) {
              <span
                class="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 py-0.5 ps-2.5 pe-1 text-xs font-medium text-primary"
              >
                {{ p.name }}
                <button
                  type="button"
                  class="inline-flex size-4 items-center justify-center rounded-full hover:bg-primary/20"
                  [attr.aria-label]="'Unfollow ' + p.name"
                  (click)="follow.togglePlayer(p.id)"
                >
                  <ng-icon name="lucideX" class="[--ng-icon__size:0.7rem]" />
                </button>
              </span>
            }
          </div>
        } @else if (!query()) {
          <p class="text-xs text-muted-foreground">
            Follow players outside your rosters here or with the 📰 button on any player card.
          </p>
        }
      </section>

      <!-- Teams -->
      <section class="flex flex-col gap-2" aria-label="Teams">
        <h3 class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          NFL teams
        </h3>
        <div class="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
          @for (team of teams; track team) {
            <button
              type="button"
              class="h-8 rounded-lg border text-xs font-semibold transition-colors"
              [class]="
                follow.followedTeams().has(team)
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background hover:border-primary/50'
              "
              [attr.aria-pressed]="follow.followedTeams().has(team)"
              (click)="follow.toggleTeam(team)"
            >
              {{ team }}
            </button>
          }
        </div>
      </section>
    </div>
  `,
})
export class FollowingSheetComponent {
  protected readonly follow = inject(NewsFollowStore);
  private readonly catalog = inject(PlayerCatalogService);
  protected readonly close = injectOverlayClose();
  protected readonly teams = NFL_TEAMS;

  protected readonly query = signal("");

  protected readonly leagueRows = computed(() => {
    const excluded = this.follow.excludedSet();
    return this.follow.leagues().map((league) => {
      const ids = this.follow
        .auto()
        .filter((a) => a.leagues.some((l) => l.id === league.id))
        .map((a) => a.playerId);
      return {
        ...league,
        total: ids.length,
        followed: ids.filter((id) => !excluded.has(id)).length,
      };
    });
  });

  protected readonly rosterGroups = computed(() => {
    const excluded = this.follow.excludedSet();
    const rows: RosterRow[] = this.follow.auto().map((a) => ({
      ...this.catalog.info(a.playerId),
      leagues: a.leagues.map((l) => l.name),
      followed: !excluded.has(a.playerId),
    }));
    const byPos = new Map<string, RosterRow[]>();
    for (const row of rows) {
      const list = byPos.get(row.position) ?? [];
      list.push(row);
      byPos.set(row.position, list);
    }
    const rank = (p: string): number => {
      const i = POSITION_ORDER.indexOf(p);
      return i === -1 ? POSITION_ORDER.length : i;
    };
    return [...byPos.entries()]
      .sort(([a], [b]) => rank(a) - rank(b))
      .map(([position, list]) => ({
        position,
        rows: list.sort(
          (a, b) => b.leagues.length - a.leagues.length || a.name.localeCompare(b.name),
        ),
      }));
  });

  protected readonly starredRows = computed(() =>
    this.follow
      .starredPlayers()
      .filter((id) => !this.follow.autoIds().has(id))
      .map((id) => this.catalog.info(id)),
  );

  protected readonly matches = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (q.length < 2) return [];
    return this.catalog
      .searchable()
      .filter((p) => p.name.toLowerCase().includes(q))
      .slice(0, 8);
  });
}
