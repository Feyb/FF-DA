import { Injector } from "@angular/core";

/**
 * Open the AI settings dialog (BYOK key, model, usage).
 * The dialog and MatDialog are loaded lazily to keep them out of the initial bundle.
 */
export async function openAiSettingsDialog(injector: Injector): Promise<void> {
  const [{ MatDialog }, { AiSettingsDialogComponent }] = await Promise.all([
    import("@angular/material/dialog"),
    import("./ai-settings-dialog.component"),
  ]);
  injector.get(MatDialog).open(AiSettingsDialogComponent, {
    width: "32rem",
    maxWidth: "95vw",
    autoFocus: "first-tabbable",
  });
}
