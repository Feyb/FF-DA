import { inject } from "@angular/core";
import { ZardDialogHost } from "@/shared/components/dialog";
import { ZardSheetHost } from "@/shared/components/sheet";

/**
 * Returns a function that closes whichever Zard overlay (dialog or sheet) hosts
 * the calling component — service-opened or declared in a template. Lets one
 * content component live in a desktop dialog or a mobile sheet.
 * Must run in an injection context.
 */
export function injectOverlayClose(): () => void {
  const dialog = inject(ZardDialogHost, { optional: true });
  const sheet = inject(ZardSheetHost, { optional: true });
  return () => {
    dialog?.requestClose();
    sheet?.requestClose();
  };
}
