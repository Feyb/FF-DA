import { Injectable, inject } from "@angular/core";
import { SwUpdate, VersionReadyEvent } from "@angular/service-worker";
import { filter } from "rxjs";

/**
 * Activates a new deploy as soon as the service worker has downloaded it,
 * so users never stay one version (and one data snapshot) behind.
 */
@Injectable({ providedIn: "root" })
export class SwUpdateService {
  private readonly swUpdate = inject(SwUpdate);

  init(): void {
    if (!this.swUpdate.isEnabled) return;

    this.swUpdate.versionUpdates
      .pipe(filter((e): e is VersionReadyEvent => e.type === "VERSION_READY"))
      .subscribe(() => {
        void this.swUpdate.activateUpdate().then(() => document.location.reload());
      });

    // Check on start and whenever the app comes back to the foreground (mobile/PWA).
    const check = () => void this.swUpdate.checkForUpdate().catch(() => undefined);
    check();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") check();
    });
  }
}
