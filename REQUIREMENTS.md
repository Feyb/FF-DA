# Requirements

## Draft Report & Grades (DG)

| ID | Requirement |
| --- | --- |
| REQ-DG-01 | The Draft page shows a "Draft report" button next to the Draft Board header. It is disabled until the selected Sleeper draft has at least one full round of picks (`picks ≥ settings.teams`), and rendered as a filled (prominent) button once the draft status is `complete` (outlined otherwise). |
| REQ-DG-02 | The report is a full-screen MatDialog (100vw × 100dvh). The dialog component and `@angular/material/dialog` are loaded via dynamic `import()`; the dialog is opened with the Draft page injector so it reads the same component-provided `DraftStore` and updates live while the draft runs. Teams come from `slot_to_roster_id` / pick `roster_id` (fallback: `draft_slot`), names from `rosterDisplayNames`. |
| REQ-DG-03 | Total value per team = sum of the consensus BaseValue (0–100, `DraftStore.baseValueByPlayer`, same mode-weighted consensus that feeds WCS) of all drafted QB/RB/WR/TE players. WCS itself is not used because it is user-specific (need multiplier, next-pick survival). |
| REQ-DG-04 | Lineup strength = sum of BaseValue of projected starters, greedily filling `league.roster_positions`: fixed QB/RB/WR/TE slots first, then REC_FLEX → WRRB_FLEX → FLEX → SUPER_FLEX with the best remaining eligible player. K/DEF/IDP/BN/IR/TAXI are ignored; empty slots count 0. When no league matching the draft's `league_id` is selected (Direct URL), a default lineup QB, RB, RB, WR, WR, TE, FLEX is used and labelled in the header. |
| REQ-DG-05 | Positional balance shows starters filled vs needed per slot type; short slots are highlighted. |
| REQ-DG-06 | Overall score = 0.6 × z(lineup strength) + 0.4 × z(total value), population z-scores across the league's teams (z = 0 when all teams are equal). Teams are sorted by score (desc); the user's team (`userRosterId`) is highlighted. |
| REQ-DG-07 | Letter grade from the overall score re-standardised across the league: A+ ≥ 1.5, A ≥ 1.0, A- ≥ 0.7, B+ ≥ 0.4, B ≥ 0.1, B- ≥ −0.2, C+ ≥ −0.5, C ≥ −0.8, C- ≥ −1.1, D ≥ −1.5, F below. |
| REQ-DG-08 | Best value pick = drafted player with the largest positive pick delta (`pick_no − consensus rank`); biggest reach = most negative. Consensus rank = rank by BaseValue within the draft's pool (rookies only for rookie drafts). Keeper picks are never value/reach. Ties go to the earlier pick. |
| REQ-DG-09 | Rule-based one-line summary per team: "Strong {pos} room" for the best needed position group with position-value z ≥ 0.75; "no starting {pos}" for an unfilled fixed starter slot, else "thin at {pos}" for the weakest group with z ≤ −0.75; "best value: {name} at {round.pick}". Fallback "Balanced draft". |
| REQ-DG-10 | All scoring is in pure, unit-tested functions (`draft-grade.util.ts`, `draft-report-input.util.ts`); the report ships in its own lazy chunk and does not increase the initial bundle. |
