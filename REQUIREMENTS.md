# Requirements

## Start/Sit lineup optimizer (SS)

Team View → Weekly Lineup panel. Pure logic in `core/utils/start-sit.util.ts`;
orchestration in `LineupSuggestionService.buildStartSitPlan()` + `TeamViewStore`.

| ID        | Requirement |
| --------- | ----------- |
| REQ-SS-01 | Team View shows a Start/Sit optimizer for the selected roster: optimal lineup vs the user's actual Sleeper starters (`roster.starters`). |
| REQ-SS-02 | Weekly score = Sleeper weekly projections (`api.sleeper.app/projections/nfl/{season}/{week}`, unofficial), scored half-PPR with 6-pt pass TD from projected stat components; `pts_half_ppr` is used only when no components are present. Unknown payload shapes / errors yield no projections. |
| REQ-SS-03 | Players on bye or with injury status Out / IR / PUP / Doubtful / Sus score 0 and are flagged. Bye = team absent from that week's projection opponents, or a confirmed nflverse bye. Players without a projection score 0. |
| REQ-SS-04 | Optimal lineup fills `league.roster_positions` starter slots (QB/RB/WR/TE/FLEX/SUPER_FLEX/REC_FLEX/WRRB_FLEX), most restrictive first; flex slots are solved exactly. Ties prefer current starters. K/DEF/IDP slots are shown, keep their current player, and are excluded from totals. IR and taxi players are never candidates. |
| REQ-SS-05 | Output: current vs optimal projected total, gain, suggested swaps ("Start X over Y, +3.4 pts" — same-position pairs first, empty slots shown as "in an empty slot"), slot-by-slot current/optimal table, and bye/injury flags for current starters. Slot reshuffles among the same starters are not swaps. |
| REQ-SS-06 | When projections are unavailable, scores fall back to redraft consensus value (FantasyCalc redraft value, 1QB/SF by league format); the UI labels the unit as "value", not points. |
| REQ-SS-07 | Week selector (1–18) defaults to the current regular-season week from `SleeperService.getNflState()` (week 1 outside the regular season). Changing week recomputes matchup grades and the plan; stale responses are discarded. |
