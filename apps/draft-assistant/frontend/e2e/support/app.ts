import type { Page } from "@playwright/test";
import { type LeagueFixture, USER } from "./league";

interface OpenOptions {
  /** The selected league. Without one the app starts signed out. */
  league?: LeagueFixture;
  /** More localStorage entries. A string is stored as it is, anything else as JSON. */
  storage?: Record<string, unknown>;
}

export class App {
  readonly consoleErrors: string[] = [];
  private opened = 0;

  constructor(readonly page: Page) {
    page.on("console", (message) => {
      if (message.type() === "error") this.consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => this.consoleErrors.push(String(error)));
  }

  async open(path: string, { league, storage = {} }: OpenOptions = {}): Promise<void> {
    const entries = {
      ...(league && {
        "draftAssistant.sleeperUser": USER,
        "draftAssistant.selectedLeague": league.info,
      }),
      ...storage,
    };
    const stored = Object.entries(entries).map(([key, value]) => [
      key,
      typeof value === "string" ? value : JSON.stringify(value),
    ]);
    await this.page.addInitScript(
      ({ id, items }) => {
        // The script also runs on a reload, which must keep what the app has stored since.
        if (sessionStorage.getItem(id)) return;
        sessionStorage.setItem(id, "done");
        for (const [key, value] of items) localStorage.setItem(key, value);
      },
      { id: `e2e-open-${++this.opened}`, items: stored },
    );
    await this.page.goto(deepLink(path));
  }
}

/** The address 404.html redirects to on GitHub Pages; index.html turns it back into the path. */
function deepLink(path: string): string {
  const [pathname, query] = path.split("?");
  return `./?${pathname}${query ? `&${query.replace(/&/g, "~and~")}` : ""}`;
}
