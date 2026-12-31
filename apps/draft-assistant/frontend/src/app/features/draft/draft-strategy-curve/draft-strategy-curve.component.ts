import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { CommonModule } from "@angular/common";
import { DraftStore } from "../draft.store";

interface CurveEntry {
  playerId: string;
  name: string;
  position: string;
  wcs: number;
  barPct: number;
  mcRate: number | null;
}

@Component({
  selector: "app-draft-strategy-curve",
  templateUrl: "./draft-strategy-curve.component.html",
  styleUrl: "./draft-strategy-curve.component.scss",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule],
})
export class DraftStrategyCurveComponent {
  protected readonly store = inject(DraftStore);

  protected readonly curveEntries = computed((): CurveEntry[] => {
    const wcsMap = this.store.weightedCompositeByPlayer();
    const mcMap = this.store.mcConfidenceByPlayer();
    const undrafted = this.store
      .rankedAvailable()
      .filter((r) => wcsMap.has(r.playerId))
      .slice(0, 12);

    if (undrafted.length === 0) return [];

    const maxWcs = Math.max(...undrafted.map((r) => wcsMap.get(r.playerId) ?? 0));

    return undrafted.map((row) => {
      const wcs = wcsMap.get(row.playerId) ?? 0;
      return {
        playerId: row.playerId,
        name: row.fullName,
        position: row.position,
        wcs: Math.round(wcs),
        barPct: maxWcs > 0 ? Math.round((wcs / maxWcs) * 100) : 0,
        mcRate: mcMap.get(row.playerId) ?? null,
      };
    });
  });
}
