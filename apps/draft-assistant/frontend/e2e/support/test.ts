import { test as base } from "@playwright/test";
import { App } from "./app";
import { missingMessage, Recordings } from "./recordings";

export { expect } from "@playwright/test";

interface Options {
  /** The date the app sees. The recordings are from this day: week 17 of the 2026 season. */
  now: string;
}

interface Fixtures {
  /** What the outside world answers. */
  data: Recordings;
  app: App;
}

export const test = base.extend<Options & Fixtures>({
  now: ["2027-01-01T12:00:00Z", { option: true }],

  // Automatic, so that a test without `data` cannot reach the network either.
  data: [
    async ({ context, baseURL, now }, use) => {
      const data = new Recordings();
      await data.attach(context, new URL(baseURL!).origin);
      await context.clock.install({ time: now });
      await use(data);
      if (data.missing.length) throw new Error(missingMessage(data.missing));
    },
    { auto: true },
  ],

  app: async ({ page }, use) => {
    await use(new App(page));
  },
});
