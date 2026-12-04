import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, input, output, signal } from "@angular/core";
import { NgIcon } from "@ng-icons/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { PlayerAlert, PlayerAlertType } from "../../../core/models/player-alert.model";
import { PlayerAlertsStatus } from "../../../core/state/player-alerts.store";

/** Number of alerts shown before "Show all" is used. */
export const ALERTS_PREVIEW_COUNT = 10;

const TYPE_ICONS: Record<PlayerAlertType, string> = {
  injury: "lucideHeartPulse",
  team: "lucideArrowLeftRight",
  depthChart: "lucideListOrdered",
  trendingAdd: "lucideTrendingUp",
  trendingDrop: "lucideTrendingDown",
};

const TYPE_LABELS: Record<PlayerAlertType, string> = {
  injury: "Injury status",
  team: "Team change",
  depthChart: "Depth chart",
  trendingAdd: "Trending add",
  trendingDrop: "Trending drop",
};

@Component({
  selector: "app-player-alerts-card",
  templateUrl: "./player-alerts-card.component.html",
  styleUrl: "./player-alerts-card.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgIcon, ZardButtonComponent],
})
export class PlayerAlertsCardComponent {
  readonly alerts = input.required<PlayerAlert[]>();
  readonly status = input.required<PlayerAlertsStatus>();
  readonly unreadCount = input(0);
  readonly baselineAt = input<number | null>(null);
  readonly error = input<string | null>(null);
  readonly markAllRead = output<void>();

  protected readonly expanded = signal(false);
  protected readonly visibleAlerts = computed(() =>
    this.expanded() ? this.alerts() : this.alerts().slice(0, ALERTS_PREVIEW_COUNT),
  );
  protected readonly hiddenCount = computed(() =>
    Math.max(0, this.alerts().length - ALERTS_PREVIEW_COUNT),
  );

  protected icon(type: PlayerAlertType): string {
    return TYPE_ICONS[type];
  }

  protected label(type: PlayerAlertType): string {
    return TYPE_LABELS[type];
  }

  protected toggleExpanded(): void {
    this.expanded.update((v) => !v);
  }
}
