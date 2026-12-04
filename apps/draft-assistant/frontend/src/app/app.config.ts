import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideZoneChangeDetection,
} from "@angular/core";
import { provideRouter } from "@angular/router";
import { provideAnimationsAsync } from "@angular/platform-browser/animations/async";
import { provideHttpClient } from "@angular/common/http";
import { provideZard } from "@/shared/core/provider/providezard";
import { provideServiceWorker } from "@angular/service-worker";

import { routes } from "./app.routes";
import { SwUpdateService } from "./core/services/sw-update.service";
import { provideAppIcons } from "./shared/app-icons";

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes),
    provideAnimationsAsync(),
    provideHttpClient(),
    provideServiceWorker("ngsw-worker.js", {
      enabled: !isDevMode(),
      registrationStrategy: "registerWhenStable:30000",
    }),
    provideAppInitializer(() => inject(SwUpdateService).init()),
    provideZard(),
    provideAppIcons(),
  ],
};
