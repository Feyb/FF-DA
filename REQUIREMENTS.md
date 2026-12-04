# Requirements

## Mock Draft Simulator (MD)

Route `/mock-draft` (nav entry "Mock"). Fully client-side practice draft against CPU
opponents; nothing is written to Sleeper.

| ID        | Requirement |
| --------- | ----------- |
| REQ-MD-01 | A lazy-loaded route `/mock-draft` and a "Mock" nav entry with its own nav icon (draft clock). |
| REQ-MD-02 | Setup form: teams (8–14), user draft slot (1..teams or Random), rounds (1–40), format (1QB / Superflex), draft mode (`DraftMode`: startup / rookie / redraft), CPU speed. |
| REQ-MD-03 | Defaults come from the selected Sleeper league (teams = `total_rosters` clamped to 8–14, rounds = roster size, Superflex if the league has `SUPER_FLEX`); otherwise 12 teams, 15 rounds, 1QB, startup, random slot. |
| REQ-MD-04 | Startup and redraft use snake order; rookie drafts use linear order. |
| REQ-MD-05 | The last-used settings are persisted via `StorageService` (`draftAssistant.mockDraft.settings`) and restored (clamped) on load; saved settings win over league defaults. |
| REQ-MD-06 | The player pool is built by `PlayerNormalizationService` for the chosen `LeagueFormat` (rookie mode → rookie variants and rookies only), ordered by the mode's **market key**; each row's `adpMean` is replaced by its 1-based **market rank** in the pool so CPU picks and survival math share one ADP scale. |
| REQ-MD-07 | Player rows are cached per format/rookie combination for the page lifetime, so restarting does not refetch. |
| REQ-MD-08 | On the user's turn, players are scored with the same WCS pipeline as the Draft page (consensus BaseValue, pAvailAtNext, tier cliff, NeedMultiplier, RunHeat, ContextMod, VNP) via the shared `wcs-pipeline.util` functions. |
| REQ-MD-09 | pAvailAtNext / VNP in the mock use the user's *following* pick when they are on the clock. |
| REQ-MD-10 | The user's roster needs use the league's starter slots when the league format matches the mock format, else a default template (QB, 2 RB, 3 WR, TE, 2 FLEX [+ SUPER_FLEX]). |
| REQ-MD-11 | CPU picks sample from the top 10 available players by market rank, weighted by ADP proximity (players at/past their market rank weight 1, later ones decay as Normal with `SurvivalService.estimateSigma`). |
| REQ-MD-12 | CPU weights are multiplied by a roster-need factor: boost empty starter slots, mildly boost open FLEX/SUPER_FLEX, strongly avoid surplus QBs in 1QB and surplus TEs, and force remaining starters once picks left ≤ unfilled starter slots. |
| REQ-MD-13 | CPU randomness is seedable: each pick uses `createRng(mixSeed(seed, pickNo))`, so a seed fully reproduces a draft (also after undo). |
| REQ-MD-14 | On the user's turn the page shows the top-5 WCS recommendations with explanations (`PickExplanationComponent`) and a searchable, position-filterable list of available players; clicking Draft makes the pick. |
| REQ-MD-15 | CPU picks animate with a selectable speed: Instant (synchronous), Fast (120 ms), Normal (600 ms). The speed can be changed during the draft. |
| REQ-MD-16 | Undo removes the user's last pick and all CPU picks after it, returning the user to the clock. |
| REQ-MD-17 | A board grid (rounds × teams) shows every pick, coloured by position, with the user's column highlighted. |
| REQ-MD-18 | Restart returns to the setup form; the draft ends when all `teams × rounds` picks are made or the pool is exhausted. |
| REQ-MD-19 | End screen: the user's roster by position, all teams' roster grid, and a grade per team = sum of drafted BaseValue vs. league average (A+ ≥ 1.12, A ≥ 1.06, B+ ≥ 1.02, B ≥ 0.98, C+ ≥ 0.94, C ≥ 0.88, else D). |
