import type { SleeperDraft, SleeperDraftPick, SleeperTradedPick } from "../../src/app/core/models";
import { type LeagueFixture, managerId } from "./league";
import { playerNamed, SLEEPER } from "./players";
import type { Recordings } from "./recordings";

export interface DraftOptions {
  /** Without a league it is a draft of the managers 1 to `teams` somewhere else. */
  league?: LeagueFixture;
  /** What can be drafted. The default fits the league. */
  kind?: "startup" | "rookie" | "redraft";
  season?: string;
  status?: "pre_draft" | "drafting" | "paused" | "complete";
  type?: "snake" | "linear" | "auction";
  rounds?: number;
  /** Only without a league, which says both itself. */
  teams?: number;
  superflex?: boolean;
  /** Names of the players picked so far, in order. */
  picks?: string[];
  tradedPicks?: SleeperTradedPick[];
}

/** What Sleeper answers for the draft. Changes to these objects show at the next request. */
export interface DraftFixture {
  info: SleeperDraft;
  picks: SleeperDraftPick[];
  tradedPicks: SleeperTradedPick[];
  /** The team on the clock takes the player. The open page sees it at its next poll. */
  pick(name: string): SleeperDraftPick;
}

/** The app asks for the drafts of every season since Sleeper exists. */
const SEASONS = Array.from({ length: 11 }, (_, i) => String(2017 + i));

const userDraftsUrlOf = (n: number, year: string) =>
  `${SLEEPER}/user/${managerId(n)}/drafts/nfl/${year}`;

/** Answers for the seasons without a draft. A league without `addDraft` needs it on the mock page. */
export function addDraftHistory(data: Recordings, teams = 12): void {
  for (let n = 1; n <= teams; n++) {
    for (const year of SEASONS) {
      data.change<SleeperDraft[]>(userDraftsUrlOf(n, year), (drafts = []) => drafts);
    }
  }
}

/** Adds a draft in which manager 1, the user, picks first. */
export function addDraft(data: Recordings, options: DraftOptions = {}): DraftFixture {
  const { league, status = "drafting", tradedPicks = [] } = options;
  const isRedraft = league?.info.settings["type"] === 0;
  const kind = options.kind ?? (isRedraft ? "redraft" : "startup");
  const teams = league?.info.total_rosters ?? options.teams ?? 12;
  const superflex =
    league?.info.roster_positions.includes("SUPER_FLEX") ?? options.superflex ?? false;
  const season = options.season ?? league?.info.season ?? "2026";
  const slots = Array.from({ length: teams }, (_, i) => i + 1);
  const userDraftsUrl = (n: number) => userDraftsUrlOf(n, season);
  const number = (data.get<SleeperDraft[]>(userDraftsUrl(1))?.length ?? 0) + 1;

  const info: SleeperDraft = {
    draft_id: `${season}10000000${String(number).padStart(2, "0")}`,
    league_id: league?.info.league_id ?? `${season}20000000${String(number).padStart(2, "0")}`,
    season,
    status,
    type: options.type ?? (kind === "rookie" ? "linear" : "snake"),
    start_time: Date.parse(`${season}-08-01T18:00:00Z`) + number * 86_400_000,
    metadata: {
      name: league?.info.name ?? `Other League ${number}`,
      scoring_type: `${kind === "redraft" ? "" : "dynasty_"}${superflex ? "2qb" : "half_ppr"}`,
    },
    settings: {
      teams,
      rounds: options.rounds ?? (kind === "rookie" ? 4 : 14),
      player_type: kind === "rookie" ? 1 : 0,
      pick_timer: 120,
      slots_qb: 1,
      slots_rb: 2,
      slots_wr: 2,
      slots_te: 1,
      slots_flex: 2,
      slots_super_flex: superflex ? 1 : 0,
      slots_bn: 6,
    },
    slot_to_roster_id: Object.fromEntries(slots.map((slot) => [slot, slot])),
    draft_order: Object.fromEntries(slots.map((slot) => [managerId(slot), slot])),
  };

  const draft: DraftFixture = {
    info,
    picks: [],
    tradedPicks,
    pick(name) {
      const pick = nextPick(data, draft, name);
      draft.picks.push(pick);
      return pick;
    },
  };
  for (const name of options.picks ?? []) draft.pick(name);

  const addTo = (url: string) =>
    data.change<SleeperDraft[]>(url, (drafts = []) => [info, ...drafts]);
  if (league) addTo(`${SLEEPER}/league/${info.league_id}/drafts`);
  for (const slot of slots) addTo(userDraftsUrl(slot));
  addDraftHistory(data, teams);
  const url = `${SLEEPER}/draft/${info.draft_id}`;
  data.set(url, info);
  data.set(`${url}/picks`, draft.picks);
  data.set(`${url}/traded_picks`, draft.tradedPicks);
  return draft;
}

function nextPick(data: Recordings, draft: DraftFixture, name: string): SleeperDraftPick {
  const player = playerNamed(data, name);
  const { info, picks, tradedPicks } = draft;
  const teams = Number(info.settings!["teams"]);
  const round = Math.floor(picks.length / teams) + 1;
  const place = (picks.length % teams) + 1;
  const slot = info.type === "snake" && round % 2 === 0 ? teams + 1 - place : place;
  const trade = tradedPicks.find(
    (t) => t.season === info.season && t.round === round && t.roster_id === slot,
  );
  const owner = trade?.owner_id ?? slot;

  return {
    draft_id: info.draft_id,
    player_id: player.player_id,
    picked_by: managerId(owner),
    roster_id: owner,
    round,
    pick_no: picks.length + 1,
    draft_slot: slot,
    is_keeper: false,
    metadata: {
      first_name: player.first_name!,
      last_name: player.last_name!,
      position: player.position,
      team: player.team ?? "",
    },
  };
}
