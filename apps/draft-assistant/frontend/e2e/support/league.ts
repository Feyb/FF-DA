import type {
  League,
  LeagueRoster,
  LeagueUser,
  SleeperMatchupEntry,
  SleeperTradedPick,
  SleeperUser,
} from "../../src/app/core/models";
import { allPlayers, playerNamed, type RecordedPlayer, SLEEPER } from "./players";
import type { Recordings } from "./recordings";

/** Manager 1 is the user and owns roster 1. All people are invented. */
export const USER: SleeperUser = {
  user_id: managerId(1),
  username: "test_manager",
  display_name: "Test Manager",
  avatar: null,
};

export function managerId(number: number): string {
  return String(1000 + number);
}

interface RosterOptions {
  /** Player names. */
  players: string[];
  reserve?: string[];
  taxi?: string[];
}

export interface LeagueOptions {
  name?: string;
  type?: "redraft" | "keeper" | "dynasty";
  season?: string;
  status?: League["status"];
  teams?: number;
  superflex?: boolean;
  /** Changes to the Half-PPR scoring, such as `{ bonus_rec_te: 0.5 }`. */
  scoring?: Record<string, number>;
  /**
   * Players by roster id. The other rosters are filled evenly, 2 QB, 4 RB, 6 WR and 2 TE each,
   * and the remaining players are free agents.
   */
  rosters?: Record<number, string[] | RosterOptions>;
}

/** What Sleeper answers for the league. Changes to these objects show at the next request. */
export interface LeagueFixture {
  info: League;
  rosters: LeagueRoster[];
  users: LeagueUser[];
  tradedPicks: SleeperTradedPick[];
}

const LEAGUE_TYPES = { redraft: 0, keeper: 1, dynasty: 2 };
const ROSTER_SHAPE = { QB: 2, RB: 4, WR: 6, TE: 2 };

const HALF_PPR = {
  pass_yd: 0.04,
  pass_td: 4,
  pass_int: -1,
  pass_2pt: 2,
  rush_yd: 0.1,
  rush_td: 6,
  rush_2pt: 2,
  rec: 0.5,
  rec_yd: 0.1,
  rec_td: 6,
  rec_2pt: 2,
  fum_lost: -2,
};

/** Adds a league of the user. The default is a running dynasty league, 12 teams, 1QB, Half-PPR. */
export function addLeague(data: Recordings, options: LeagueOptions = {}): LeagueFixture {
  const { season = "2026", teams = 12, type = "dynasty" } = options;
  const leaguesUrl = `${SLEEPER}/user/${USER.user_id}/leagues/nfl/${season}`;
  const number = (data.get<League[]>(leaguesUrl)?.length ?? 0) + 1;

  const info: League = {
    league_id: `${season}00000000${String(number).padStart(2, "0")}`,
    name: options.name ?? "Test League",
    season,
    status: options.status ?? "in_season",
    sport: "nfl",
    total_rosters: teams,
    avatar: null,
    previous_league_id: null,
    settings: {
      type: LEAGUE_TYPES[type],
      num_teams: teams,
      draft_rounds: 4,
      playoff_week_start: 15,
      reserve_slots: 2,
      taxi_slots: type === "dynasty" ? 3 : 0,
    },
    scoring_settings: { ...HALF_PPR, ...options.scoring },
    roster_positions: [
      "QB",
      "RB",
      "RB",
      "WR",
      "WR",
      "TE",
      "FLEX",
      "FLEX",
      ...(options.superflex ? ["SUPER_FLEX"] : []),
      ...Array<string>(6).fill("BN"),
    ],
  };

  const numbers = Array.from({ length: teams }, (_, i) => i + 1);
  const league: LeagueFixture = {
    info,
    rosters: buildRosters(data, info, numbers, options.rosters ?? {}),
    users: numbers.map((n) =>
      n === 1
        ? USER
        : { user_id: managerId(n), display_name: `Manager ${n}`, username: null, avatar: null },
    ),
    tradedPicks: [],
  };

  const url = `${SLEEPER}/league/${info.league_id}`;
  data.set(`${SLEEPER}/user/${USER.username}`, USER);
  data.change<League[]>(leaguesUrl, (leagues = []) => [...leagues, info]);
  data.set(url, info);
  data.set(`${url}/rosters`, league.rosters);
  data.set(`${url}/users`, league.users);
  data.set(`${url}/traded_picks`, league.tradedPicks);
  data.set(`${url}/drafts`, []);
  for (let week = 1; week <= 18; week++)
    data.set(`${url}/matchups/${week}`, matchups(league.rosters));
  return league;
}

/** Every week, team 1 plays team 2, team 3 plays team 4 and so on. */
function matchups(rosters: LeagueRoster[]): SleeperMatchupEntry[] {
  return rosters.map(({ roster_id, players, starters }) => ({
    roster_id,
    matchup_id: Math.ceil(roster_id / 2),
    points: 0,
    players,
    starters,
    starters_points: null,
    players_points: null,
  }));
}

function buildRosters(
  data: Recordings,
  info: League,
  numbers: number[],
  chosen: Record<number, string[] | RosterOptions>,
): LeagueRoster[] {
  const idsOf = (names: string[] = []) => names.map((name) => playerNamed(data, name).player_id);
  const given = new Map(
    Object.entries(chosen).map(([number, roster]) => {
      const { players, reserve, taxi } = Array.isArray(roster) ? { players: roster } : roster;
      const parts = { reserve: idsOf(reserve), taxi: idsOf(taxi) };
      return [
        Number(number),
        { ...parts, players: [...idsOf(players), ...parts.reserve, ...parts.taxi] },
      ];
    }),
  );
  const taken = new Set([...given.values()].flatMap((roster) => roster.players));
  const all = allPlayers(data);
  const free = all.filter((player) => !taken.has(player.player_id));
  const filled = dealOut(
    free,
    numbers.filter((n) => !given.has(n)),
  );
  const byId = new Map(all.map((player) => [player.player_id, player]));

  return numbers.map((number) => {
    const { players, reserve, taxi } = given.get(number) ?? {
      players: filled.get(number)!,
      reserve: [],
      taxi: [],
    };
    const active = players.filter((id) => !reserve.includes(id) && !taxi.includes(id));
    return {
      roster_id: number,
      owner_id: managerId(number),
      league_id: info.league_id,
      players,
      starters: pickStarters(
        active.map((id) => byId.get(id)!),
        info.roster_positions,
      ),
      reserve,
      taxi,
      picks: null,
      settings: { wins: 0, losses: 0, ties: 0, fpts: 0, fpts_decimal: 0 },
    };
  });
}

/** Snake order within each position, so that the teams are about equally strong. */
function dealOut(players: RecordedPlayer[], teams: number[]): Map<number, string[]> {
  const rosters = new Map<number, string[]>(teams.map((team) => [team, []]));
  for (const [position, count] of Object.entries(ROSTER_SHAPE)) {
    const pool = players.filter((player) => player.position === position);
    for (let round = 0; round < count; round++) {
      for (const team of round % 2 ? teams.toReversed() : teams) {
        const player = pool.shift();
        if (player) rosters.get(team)!.push(player.player_id);
      }
    }
  }
  return rosters;
}

function pickStarters(players: RecordedPlayer[], rosterPositions: string[]): string[] {
  const allowed: Record<string, string[]> = {
    FLEX: ["RB", "WR", "TE"],
    SUPER_FLEX: ["QB", "RB", "WR", "TE"],
  };
  const open = [...players];
  return rosterPositions
    .filter((slot) => slot !== "BN")
    .map((slot) => {
      const index = open.findIndex((p) => (allowed[slot] ?? [slot]).includes(p.position));
      // Sleeper marks an empty slot with "0".
      return index < 0 ? "0" : open.splice(index, 1)[0].player_id;
    });
}
