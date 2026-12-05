import { DecimalPipe } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";
import { NgIcon } from "@ng-icons/core";
import { ZardBadgeComponent } from "@/shared/components/badge";
import { ZardButtonComponent } from "@/shared/components/button";
import { ZardInputComponent } from "@/shared/components/input";
import { ZardNativeSelectDirective } from "@/shared/components/native-select";
import { ZardSonnerService } from "@/shared/components/sonner";
import { ZardSwitchComponent } from "@/shared/components/switch";
import type { TradeAsset, TradeTeamInput } from "../../../core/models/trade.models";
import { StorageService } from "../../../core/services/storage.service";
import { TradesStore } from "../trades.store";
import {
  CALC_MAX_ASSETS,
  type CalcSide,
  decodeCalcSelection,
  encodeCalcSelection,
  evaluateCalcTrade,
  resolveSideAssets,
} from "./trade-calculator.util";

/** Query param holding the shareable calculator state (REQ-TC-08). */
export const CALC_QUERY_PARAM = "calc";
const CALC_STORAGE_PREFIX = "draftAssistant.tradeCalc.";
const SEARCH_LIMIT = 8;

/**
 * Manual Trade Calculator (REQ-TC-*): build any trade with one partner and see
 * value, fairness, team-score change, reasons and a "Balance it" hint live.
 * Reads league data from the page-level `TradesStore`.
 */
@Component({
  selector: "app-trade-calculator",
  templateUrl: "./trade-calculator.component.html",
  styleUrl: "./trade-calculator.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DecimalPipe,
    NgIcon,
    ZardBadgeComponent,
    ZardButtonComponent,
    ZardInputComponent,
    ZardNativeSelectDirective,
    ZardSwitchComponent,
  ],
})
export class TradeCalculatorComponent {
  protected readonly store = inject(TradesStore);
  private readonly storage = inject(StorageService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ZardSonnerService);

  protected readonly maxAssets = CALC_MAX_ASSETS;
  protected readonly partnerRosterId = signal<number | null>(null);
  protected readonly giveIds = signal<string[]>([]);
  protected readonly getIds = signal<string[]>([]);
  protected readonly anyMode = signal<Record<CalcSide, boolean>>({ you: false, partner: false });
  protected readonly query = signal<Record<CalcSide, string>>({ you: "", partner: "" });
  protected readonly openSide = signal<CalcSide | null>(null);

  private hydratedLeague: string | null = null;

  protected readonly ctx = this.store.calcContext;

  protected readonly userTeam = computed<TradeTeamInput | null>(() => {
    const ctx = this.ctx();
    const team = ctx?.teams.find((t) => t.rosterId === ctx.userRosterId);
    if (!team) return null;
    return { ...team, direction: this.store.isRedraft() ? "contend" : this.store.direction() };
  });

  protected readonly partnerTeam = computed<TradeTeamInput | null>(() => {
    const id = this.partnerRosterId();
    return this.ctx()?.teams.find((t) => t.rosterId === id) ?? null;
  });

  protected readonly sides = computed(() => [
    { key: "you" as CalcSide, title: "You give", team: this.userTeam() },
    {
      key: "partner" as CalcSide,
      title: `${this.partnerTeam()?.ownerName ?? "Partner"} gives`,
      team: this.partnerTeam(),
    },
  ]);

  protected readonly partnerOptions = computed(() => this.store.partners());

  /** Players on neither roster (hypothetical "Any player" assets). */
  private readonly outsiders = computed<TradeAsset[]>(() => {
    const ctx = this.ctx();
    if (!ctx) return [];
    const taken = new Set(
      [...(this.userTeam()?.assets ?? []), ...(this.partnerTeam()?.assets ?? [])].map((a) => a.id),
    );
    return ctx.players.filter((p) => !taken.has(p.id));
  });

  protected readonly give = computed(() =>
    resolveSideAssets(this.giveIds(), this.userTeam()?.assets ?? [], this.outsiders()),
  );
  protected readonly get = computed(() =>
    resolveSideAssets(this.getIds(), this.partnerTeam()?.assets ?? [], this.outsiders()),
  );

  protected readonly result = computed(() => {
    const ctx = this.ctx();
    const user = this.userTeam();
    const partner = this.partnerTeam();
    if (!ctx || !user || !partner) return null;
    return evaluateCalcTrade({
      user,
      partner,
      give: this.give(),
      get: this.get(),
      rosterPositions: ctx.rosterPositions,
      fairnessKey: ctx.fairnessKey,
      leagueRanks: ctx.leagueRanks,
    });
  });

  protected readonly valueKey = computed(() => this.ctx()?.fairnessKey ?? "dynastyValue");

  private readonly encoded = computed(() => {
    const partnerRosterId = this.partnerRosterId();
    if (partnerRosterId === null) return null;
    return encodeCalcSelection({
      partnerRosterId,
      give: this.give().map((a) => a.id),
      get: this.get().map((a) => a.id),
    });
  });

  constructor() {
    // Hydrate once per league: URL (?calc=) first, then the per-league saved state.
    effect(() => {
      const ctx = this.ctx();
      const leagueId = this.store.leagueId();
      if (!ctx || !leagueId || leagueId === this.hydratedLeague) return;
      this.hydratedLeague = leagueId;
      untracked(() => this.hydrate(leagueId));
    });

    // Persist + mirror into the URL whenever the trade changes.
    effect(() => {
      const encoded = this.encoded();
      const leagueId = this.store.leagueId();
      if (!leagueId || this.hydratedLeague !== leagueId) return;
      untracked(() => {
        this.storage.setItem(CALC_STORAGE_PREFIX + leagueId, encoded);
        if (this.route.snapshot.queryParamMap.get(CALC_QUERY_PARAM) !== encoded) {
          void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: { [CALC_QUERY_PARAM]: encoded },
            queryParamsHandling: "merge",
            replaceUrl: true,
          });
        }
      });
    });
  }

  private hydrate(leagueId: string): void {
    const ctx = this.ctx();
    if (!ctx) return;
    const fromUrl = decodeCalcSelection(this.route.snapshot.queryParamMap.get(CALC_QUERY_PARAM));
    const saved = decodeCalcSelection(this.storage.getItem<string>(CALC_STORAGE_PREFIX + leagueId));
    const valid = (sel: typeof fromUrl) =>
      sel &&
      sel.partnerRosterId !== ctx.userRosterId &&
      ctx.teams.some((t) => t.rosterId === sel.partnerRosterId)
        ? sel
        : null;
    const sel = valid(fromUrl) ?? valid(saved);
    this.partnerRosterId.set(sel?.partnerRosterId ?? this.partnerOptions()[0]?.rosterId ?? null);
    this.giveIds.set(sel?.give ?? []);
    this.getIds.set(sel?.get ?? []);
    this.query.set({ you: "", partner: "" });
  }

  protected sideAssets(side: CalcSide): TradeAsset[] {
    return side === "you" ? this.give() : this.get();
  }

  /** Autocomplete matches: the side's roster + owned picks, or any outside player. */
  protected matches(side: CalcSide): TradeAsset[] {
    const key = this.valueKey();
    const q = this.query()[side].trim().toLowerCase();
    const chosen = new Set([...this.giveIds(), ...this.getIds()]);
    const pool = this.anyMode()[side]
      ? this.outsiders()
      : ((side === "you" ? this.userTeam() : this.partnerTeam())?.assets ?? []);
    if (this.anyMode()[side] && q.length < 2) return [];
    return pool
      .filter((a) => !chosen.has(a.id) && (!q || a.name.toLowerCase().includes(q)))
      .sort((a, b) => b[key] - a[key])
      .slice(0, SEARCH_LIMIT);
  }

  protected onPartnerChange(event: Event): void {
    const value = Number((event.target as HTMLSelectElement | null)?.value);
    if (!Number.isFinite(value)) return;
    this.partnerRosterId.set(value);
    // Partner-side assets belonged to the previous partner.
    this.getIds.set([]);
  }

  protected onQueryInput(side: CalcSide, event: Event): void {
    this.setQuery(side, (event.target as HTMLInputElement | null)?.value ?? "");
  }

  protected setQuery(side: CalcSide, value: string): void {
    this.query.update((q) => ({ ...q, [side]: value }));
    this.openSide.set(side);
  }

  protected setAnyMode(side: CalcSide, on: boolean): void {
    this.anyMode.update((m) => ({ ...m, [side]: on }));
  }

  protected add(side: CalcSide, asset: TradeAsset): void {
    const ids = side === "you" ? this.giveIds : this.getIds;
    if (ids().length >= CALC_MAX_ASSETS || ids().includes(asset.id)) return;
    ids.update((list) => [...list, asset.id]);
    this.query.update((q) => ({ ...q, [side]: "" }));
  }

  protected remove(side: CalcSide, id: string): void {
    (side === "you" ? this.giveIds : this.getIds).update((list) => list.filter((x) => x !== id));
  }

  protected clear(): void {
    this.giveIds.set([]);
    this.getIds.set([]);
  }

  protected closeSearch(): void {
    this.openSide.set(null);
  }

  protected isHypothetical(side: CalcSide, asset: TradeAsset): boolean {
    const team = side === "you" ? this.userTeam() : this.partnerTeam();
    return !team?.assets.some((a) => a.id === asset.id);
  }

  protected copyLink(): void {
    const url = window.location.href;
    navigator.clipboard
      ?.writeText(url)
      .then(() => this.toast.show("Trade link copied", { duration: 2500 }))
      .catch(() => this.toast.show("Could not copy the link", { duration: 2500 }));
  }

  protected pct(value: number): string {
    return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(1)} %`;
  }

  protected posClass(position: string): string {
    return ["QB", "RB", "WR", "TE"].includes(position) ? `pos-${position.toLowerCase()}` : "";
  }
}
