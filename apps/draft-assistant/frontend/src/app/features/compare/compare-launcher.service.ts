import { BreakpointObserver } from "@angular/cdk/layout";
import { inject, Injectable } from "@angular/core";
import { MatBottomSheet } from "@angular/material/bottom-sheet";
import { MatDialog } from "@angular/material/dialog";

/** Same breakpoint the app shell uses to switch to the mobile bottom nav. */
export const COMPARE_MOBILE_QUERY = "(max-width: 767px)";

/**
 * Opens the lazily-loaded Compare view (REQ-PC-05): a bottom sheet on mobile,
 * a dialog on desktop. The view reads the selection from CompareStore directly.
 */
@Injectable({ providedIn: "root" })
export class CompareLauncherService {
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly dialog = inject(MatDialog);
  private readonly bottomSheet = inject(MatBottomSheet);

  async open(): Promise<void> {
    const { CompareViewComponent } = await import("./compare-view/compare-view.component");
    if (this.breakpoints.isMatched(COMPARE_MOBILE_QUERY)) {
      this.bottomSheet.open(CompareViewComponent, { panelClass: "compare-sheet-panel" });
    } else {
      this.dialog.open(CompareViewComponent, {
        width: "min(960px, 95vw)",
        maxWidth: "95vw",
        maxHeight: "90vh",
        autoFocus: "dialog",
        panelClass: "compare-dialog-panel",
      });
    }
  }
}
