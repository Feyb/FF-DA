import { ApplicationConfig, inject, isDevMode, provideAppInitializer } from "@angular/core";
import { provideRouter } from "@angular/router";
import { provideHttpClient } from "@angular/common/http";
import { provideZard } from "@/shared/core/provider/providezard";
import { provideServiceWorker } from "@angular/service-worker";

import { routes } from "./app.routes";
import { SwUpdateService } from "./core/services/sw-update.service";
import { provideAppIcons } from "./shared/app-icons";

export const appConfig: ApplicationConfig = {
  providers: [
    provideRouter(routes),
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
