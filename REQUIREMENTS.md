# Requirements

## Waiver Wire suggestions (WW)

Feature code: `apps/draft-assistant/frontend/src/app/features/waivers/` (pure logic in `waivers.util.ts`).

| ID | Requirement |
| --- | --- |
| REQ-WW-01 | A lazy-loaded route `/waivers` with a "Waivers" nav entry (own nav icon) lists suggestions for the league selected in Home; without a league it shows a "No league selected" hint. |
| REQ-WW-02 | **Free agents** = Sleeper catalog players at QB/RB/WR/TE, active, with an NFL team, not on any roster (`players`, `reserve`, `taxi`) of the selected league. The top 50 after filters are shown. |
| REQ-WW-03 | **Waiver value** is a consensus BaseValue (0-100, `ConsensusAggregatorService`). League `settings.type` 1 (keeper) / 2 (dynasty) → dynasty mode: KTC rank + Flock average rank + FantasyCalc dynasty value (weights 1/1/1). Otherwise redraft mode: FantasyCalc redraft value + FFC ADP (weights 1/1). Players no source ranks get value 0. |
| REQ-WW-04 | **Waiver score** = 1.0 × value + trending boost + need boost. Trending boost = 15 × ln(1+adds)/ln(1+maxAdds) using Sleeper `/players/nfl/trending/add` (24 h, top 100); 0 when not trending. Need boost = 10 × clamp((50 − weakest eligible starter value)/50, 0, 1) for the candidate's position, where the user's lineup is the greedy best fill of `league.roster_positions` (QB, RB, WR, TE, FLEX, WRRB_FLEX, REC_FLEX, SUPER_FLEX; empty slot = 0). Ties: higher value, then name. |
| REQ-WW-05 | **Drop suggestion**: when the active roster (excluding IR/taxi) is at capacity (`roster_positions` minus IR/TAXI), suggest the lowest-value bench QB/RB/WR/TE whose removal leaves every filled starter slot filled; K/DEF/IDP are never suggested. Below capacity → "open roster spot". Each add shows net value gain = add value − drop value. |
| REQ-WW-06 | Without a roster owned by the signed-in user, need boost, drop and bid hints are off and a notice is shown. |
| REQ-WW-07 | **FAAB**: if `league.settings.waiver_type === 2`, budget = `settings.waiver_budget`, remaining = budget − `roster.settings.waiver_budget_used`; suggested bid = floor(remaining × pct), min $1 while budget remains, max remaining. Tier table by score: ≥80 → 30 % (Priority add), ≥60 → 15 % (Strong add), ≥40 → 5 % (Depth add), else 1 % (Speculative). Otherwise show waiver priority (`roster.settings.waiver_position`). |
| REQ-WW-08 | Filters: position chips (at least one stays selected), rookies only, hide injured (any Sleeper injury designation). Filters persist in localStorage (`draftAssistant.waiverFilters`). Each row shows injury badge, rookie badge, team, age, bye week (FFC; "—" if unknown), trending adds and score breakdown. |
| REQ-WW-09 | Trending and FantasyCalc dynasty fetch failures degrade silently (no boost / fewer sources); Sleeper roster or catalog failure shows the error state with retry. |
