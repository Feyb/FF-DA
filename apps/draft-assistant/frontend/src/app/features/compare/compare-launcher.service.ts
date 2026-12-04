import { BreakpointObserver } from "@angular/cdk/layout";
import { inject, Injectable } from "@angular/core";
import { ZardDialogService } from "@/shared/components/dialog";
import { ZardSheetService } from "@/shared/components/sheet";

/** Same breakpoint the app shell uses to switch to the mobile bottom nav. */
export const COMPARE_MOBILE_QUERY = "(max-width: 767px)";

/**
 * Opens the lazily-loaded Compare view (REQ-PC-05): a bottom sheet on mobile,
 * a dialog on desktop. The view reads the selection from CompareStore directly
 * and renders its own header/close controls.
 */
@Injectable({ providedIn: "root" })
export class CompareLauncherService {
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly dialog = inject(ZardDialogService);
  private readonly sheet = inject(ZardSheetService);

  async open(): Promise<void> {
    const { CompareViewComponent } = await import("./compare-view/compare-view.component");
    if (this.breakpoints.isMatched(COMPARE_MOBILE_QUERY)) {
      this.sheet.create({
        zContent: CompareViewComponent,
        zSide: "bottom",
        zHeight: "85vh",
        zHideFooter: true,
        zClosable: false,
      });
    } else {
      this.dialog.create({
        zContent: CompareViewComponent,
        zWidth: "min(960px, 95vw)",
        zHideFooter: true,
        zClosable: false,
        zCustomClasses: "max-h-[90vh] overflow-y-auto",
      });
    }
  }
}
