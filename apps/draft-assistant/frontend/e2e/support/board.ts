import type { Locator, Page } from "@playwright/test";

/** The player list of the draft page. */
export class Board {
  readonly list: Locator;

  constructor(page: Page) {
    this.list = page.getByRole("region", { name: "All players" });
  }

  /** The player rows in the order of the chosen sort. */
  get rows(): Locator {
    return this.list.locator(".player-cols:not(.player-cols-head)");
  }

  /** Searches for the player and gives the rank cell of the chosen sort, such as "FP". */
  async rankOf(name: string, sortLabel: string): Promise<Locator> {
    await this.list.getByRole("textbox", { name: "Search players" }).fill(name);
    return this.list
      .locator(".player-cols")
      .filter({ hasText: name })
      .getByTitle(sortLabel, { exact: true });
  }
}
