import type { League } from "../../../core/models";
import { sortLeaguesForSwitcher } from "./league-switcher.util";

const league = (id: string, name: string): League => ({ league_id: id, name }) as League;

describe("sortLeaguesForSwitcher", () => {
  it("puts the selected league first and sorts the rest by name", () => {
    const out = sortLeaguesForSwitcher(
      [league("1", "Zeta"), league("2", "Alpha"), league("3", "Mid")],
      league("3", "Mid"),
    );
    expect(out.map((l) => l.league_id)).toEqual(["3", "2", "1"]);
  });

  it("keeps the selected league when the list doesn't contain it", () => {
    const out = sortLeaguesForSwitcher([league("1", "A")], league("9", "By ID"));
    expect(out.map((l) => l.league_id)).toEqual(["9", "1"]);
  });

  it("works without a selection", () => {
    expect(
      sortLeaguesForSwitcher([league("2", "B"), league("1", "A")], null).map((l) => l.name),
    ).toEqual(["A", "B"]);
  });
});
