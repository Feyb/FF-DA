import { matchPlayers } from "./player-match.util";
import { normalizeName } from "./name-normalization.util";

const sleeper = (playerId: string, fullName: string, position: string, team: string | null) => ({
  playerId,
  fullName,
  position,
  team,
});
const src = (playerName: string, position: string, team: string | null, id?: string) => ({
  playerName,
  position,
  team,
  id,
});
const byId = (s: { id?: string }) => s.id;

describe("normalizeName", () => {
  it("ignores generational suffixes, case and punctuation", () => {
    for (const n of ["Kenneth Walker III", "kenneth walker", "Kenneth Walker Jr."]) {
      expect(normalizeName(n)).toBe("kennethwalker");
    }
    expect(normalizeName("Ja'Marr Chase")).toBe("jamarrchase");
    expect(normalizeName("A.J. Brown")).toBe("ajbrown");
  });
});

describe("matchPlayers", () => {
  it("matches names that differ only by suffix", () => {
    const m = matchPlayers(
      [sleeper("1", "Kenneth Walker", "RB", "SEA")],
      [src("Kenneth Walker III", "RB", "SEA")],
    );
    expect(m.get("1")?.playerName).toBe("Kenneth Walker III");
  });

  it("prefers the Sleeper ID over the name", () => {
    const m = matchPlayers(
      [sleeper("1", "Marquise Brown", "WR", "KC"), sleeper("2", "Hollywood Brown", "WR", null)],
      [src("Hollywood Brown", "WR", "KC", "1")],
      byId,
    );
    expect(m.get("1")?.playerName).toBe("Hollywood Brown");
    expect(m.has("2")).toBeFalse();
  });

  it("gives a value to only one of two players with the same name", () => {
    const m = matchPlayers(
      [sleeper("1", "Mike Williams", "WR", "NYJ"), sleeper("2", "Mike Williams", "WR", "LAC")],
      [src("Mike Williams", "WR", "LAC")],
    );
    expect([...m.keys()]).toEqual(["2"]);
  });

  it("does not match another position on another team", () => {
    const m = matchPlayers(
      [sleeper("1", "Josh Allen", "TE", "JAX")],
      [src("Josh Allen", "QB", "BUF")],
    );
    expect(m.size).toBe(0);
  });

  it("keeps both entries when two players share a name but not a position", () => {
    const m = matchPlayers(
      [sleeper("1", "Chris Jones", "RB", "A"), sleeper("2", "Chris Jones", "WR", "B")],
      [src("Chris Jones", "WR", "B"), src("Chris Jones", "RB", "A")],
    );
    expect(m.get("1")?.position).toBe("RB");
    expect(m.get("2")?.position).toBe("WR");
  });

  it("leaves an ambiguous entry out instead of guessing", () => {
    const m = matchPlayers(
      [sleeper("1", "Mike Williams", "WR", "NYJ"), sleeper("2", "Mike Williams", "WR", "LAC")],
      [src("Mike Williams", "WR", null)],
    );
    expect(m.size).toBe(0);
  });

  it("does not hand an entry with an unknown Sleeper ID to a namesake", () => {
    const m = matchPlayers(
      [sleeper("1", "Mike Williams", "WR", "NYJ")],
      [src("Mike Williams", "WR", "LAC", "99")],
      byId,
    );
    expect(m.size).toBe(0);
  });

  it("understands the team codes of other sources", () => {
    const m = matchPlayers(
      [sleeper("1", "Mike Williams", "WR", "NYJ"), sleeper("2", "Mike Williams", "WR", "KC")],
      [src("Mike Williams", "WR", "KCC")],
    );
    expect([...m.keys()]).toEqual(["2"]);
  });
});
