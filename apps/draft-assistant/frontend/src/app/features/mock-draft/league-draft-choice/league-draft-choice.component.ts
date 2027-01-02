import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { ZardSwitchComponent } from "@/shared/components/switch";
import { MockDraftStore } from "../mock-draft.store";
import { MOCK_MAX_TEAMS, MOCK_MIN_TEAMS } from "../mock-draft-engine.util";

/** Whether the mock takes over the league's draft, and where its order comes from. */
@Component({
  selector: "app-league-draft-choice",
  templateUrl: "./league-draft-choice.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardSwitchComponent],
})
export class LeagueDraftChoiceComponent {
  protected readonly store = inject(MockDraftStore);

  /** For a started mock: no choice, and only what could not be loaded. */
  readonly onlyProblems = input(false);

  protected readonly isReady = computed(() => this.store.leagueDraft()?.state === "ready");

  private readonly problem = computed((): string | null => {
    const draft = this.store.leagueDraft();
    if (!this.store.settings().useLeagueDraft || !draft) return null;
    switch (draft.state) {
      case "failed":
        return "The league's draft could not be loaded, so this is a free mock.";
      case "wrong size":
        return `The league's draft has ${draft.teams} teams. A mock draft has ${MOCK_MIN_TEAMS} to ${MOCK_MAX_TEAMS}, so this is a free mock.`;
      case "ready": {
        const missing = draft.missing.join(" and ");
        if (!missing) return null;
        return `${missing[0].toUpperCase()}${missing.slice(1)} could not be loaded.`;
      }
    }
  });

  protected readonly note = computed((): string | null => {
    const problem = this.problem();
    if (this.onlyProblems()) return problem;
    if (this.store.league() === null) return null;
    if (this.store.leagueDraftsLoading()) return "Loading the league's draft…";
    if (!this.isReady()) {
      return (
        problem ??
        "The league has no open draft of this type with an order in Sleeper, so this is a free mock."
      );
    }
    if (!this.store.settings().useLeagueDraft) {
      return "Free mock without the league's order, trades and keepers.";
    }
    return problem
      ? `The order comes from the league's draft in Sleeper. ${problem}`
      : "Order, trades and keepers come from the league's draft in Sleeper.";
  });
}
