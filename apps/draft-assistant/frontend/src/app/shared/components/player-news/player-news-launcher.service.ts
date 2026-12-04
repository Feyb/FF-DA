import { BreakpointObserver } from "@angular/cdk/layout";
import { inject, Injectable } from "@angular/core";
import { ZardSheetService } from "@/shared/components/sheet";
import type { PlayerNewsSheetData } from "./player-news-sheet.component";

const MOBILE_QUERY = "(max-width: 767px)";

/** Opens one player's news: a bottom sheet on mobile, a right sheet on desktop. */
@Injectable({ providedIn: "root" })
export class PlayerNewsLauncherService {
  private readonly breakpoints = inject(BreakpointObserver);
  private readonly sheet = inject(ZardSheetService);

  async open(playerId: string): Promise<void> {
    const { PlayerNewsSheetComponent } = await import("./player-news-sheet.component");
    const mobile = this.breakpoints.isMatched(MOBILE_QUERY);
    this.sheet.create<InstanceType<typeof PlayerNewsSheetComponent>, PlayerNewsSheetData>({
      zContent: PlayerNewsSheetComponent,
      zData: { playerId },
      zSide: mobile ? "bottom" : "right",
      zHeight: mobile ? "85vh" : undefined,
      zWidth: mobile ? undefined : "min(460px, 100vw)",
      zHideFooter: true,
      zClosable: false,
    });
  }
}
