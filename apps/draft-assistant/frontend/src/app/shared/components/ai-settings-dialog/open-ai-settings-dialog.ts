import { Injector } from "@angular/core";

/** Loaded lazily to keep it out of the initial bundle. */
export async function openAiSettingsDialog(injector: Injector): Promise<void> {
  const [{ ZardDialogService }, { AiSettingsDialogComponent }] = await Promise.all([
    import("@/shared/components/dialog"),
    import("./ai-settings-dialog.component"),
  ]);
  injector.get(ZardDialogService).create({
    zContent: AiSettingsDialogComponent,
    zTitle: "AI settings",
    zHideFooter: true,
    zWidth: "min(32rem, 95vw)",
  });
}
