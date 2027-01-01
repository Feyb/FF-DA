import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { ZardButtonComponent } from "@/shared/components/button";
import { DraftHistoryStore } from "../../../core/services/draft-history/draft-history.store";

/** One line under the board about the stored draft history (REQ-HIST-06, REQ-HIST-07). */
@Component({
  selector: "app-draft-history-status",
  templateUrl: "./draft-history-status.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ZardButtonComponent],
})
export class DraftHistoryStatusComponent {
  protected readonly history = inject(DraftHistoryStore);

  protected readonly message = computed(() => {
    const count = this.history.drafts().length;
    switch (this.history.status()) {
      case "idle":
        return "";
      case "loading":
        return "Loading draft history…";
      case "ready":
        return `Draft history: ${count} finished ${count === 1 ? "draft" : "drafts"} of these managers`;
      case "failed":
        return count > 0
          ? "Some of the draft history could not be loaded."
          : "Draft history could not be loaded.";
      case "deleted":
        return "Draft history deleted. It loads again when you open a draft.";
      case "deleteFailed":
        return "Draft history could not be deleted. Please try again.";
    }
  });
}
