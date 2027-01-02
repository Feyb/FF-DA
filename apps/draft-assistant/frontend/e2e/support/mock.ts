import { expect, type Locator, type Page } from "@playwright/test";
import { addDraftHistory } from "./draft";
import { addLeague, type LeagueFixture, type LeagueOptions } from "./league";
import type { Recordings } from "./recordings";

/** A league whose managers have no earlier drafts. */
export function addMockLeague(data: Recordings, options: LeagueOptions = {}): LeagueFixture {
  addDraftHistory(data, options.teams);
  return addLeague(data, options);
}

type DraftMode = "Startup / Dynasty" | "Rookie Draft" | "Redraft / Win-now";

export interface MockChoices {
  mode?: DraftMode;
  teams?: number;
  slot?: number;
  rounds?: number;
  /** The default is instant. */
  speed?: "Instant" | "Fast" | "Normal";
}

/** The setup and the board of the mock draft page. */
export class MockDraft {
  readonly league: Locator;
  readonly mode: Locator;
  readonly teams: Locator;
  readonly rounds: Locator;
  readonly rookieClass: Locator;
  readonly prospects: Locator;
  /** Shows one team at a time on a narrow page. */
  readonly teamPicker: Locator;
  /** Rows of the list of available players. */
  readonly players: Locator;

  constructor(private readonly page: Page) {
    this.league = page.getByLabel("Settings from league");
    this.mode = page.getByLabel("Draft mode");
    this.teams = page.getByLabel(/^\s*Teams/);
    this.rounds = page.getByLabel("Rounds");
    this.rookieClass = page.getByLabel("Rookie class");
    this.prospects = page.getByRole("switch", { name: "Include 2027 rookies" });
    this.teamPicker = page.getByLabel("Team", { exact: true });
    this.players = page
      .locator("ul li")
      .filter({ has: page.getByRole("button", { name: "Draft", exact: true }) });
  }

  async choose({ mode, teams, slot, rounds, speed = "Instant" }: MockChoices): Promise<void> {
    if (mode) await this.mode.selectOption({ label: mode });
    if (teams) await this.teams.selectOption({ label: String(teams) });
    if (slot) await this.page.getByLabel("Your draft slot").selectOption({ label: String(slot) });
    if (rounds) {
      await this.rounds.fill(String(rounds));
      await this.rounds.blur();
    }
    await this.page.getByRole("button", { name: speed }).click();
  }

  /** A choice of "Format" or "CPU speed". */
  option(name: string): Locator {
    return this.page.getByRole("button", { name, exact: true });
  }

  async start(): Promise<void> {
    await this.page.getByRole("button", { name: "Start mock draft" }).click();
  }

  /** Takes the first recommendation in each of the user's picks. */
  async draftToTheEnd(picks: number): Promise<void> {
    const draft = this.page.getByRole("button", { name: "Draft", exact: true }).first();
    for (let n = 0; n < picks; n++) await draft.click();
    await expect(this.page.getByText("Draft complete")).toBeVisible();
  }

  async overflow(): Promise<number> {
    return this.page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  }
}
