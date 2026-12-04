# Requirements

## Trade Suggestions (`/trades`)

| ID | Requirement |
| --- | --- |
| REQ-TR-01 | Lazy route `trades` → `TradesComponent`; `NAV_LINKS` entry "Trades" (after Team) with the `trade` nav icon. |
| REQ-TR-02 | Consensus Trade Value (`TradeValueService`): each source rescaled so its #1 asset = 10000. `dynastyValue` = weighted mean FC 0.35 / KTC 0.35 / Flock 0.15 / FantasyPros 0.15, weights renormalised over present sources; no source → not tradeable. Flock and FantasyPros ranks become values via the FantasyCalc rank→value curve of the same format. `redraftValue` = FC redraft value (fallback `dynastyValue`). Format-aware (1QB vs Superflex). |
| REQ-TR-03 | Draft picks (FantasyCalc values only): ownership = own picks + Sleeper league `traded_picks`; 3 seasons (current season while its draft is pending, else next season onward); rounds from `settings.draft_rounds` (default 4). First season: Early/Mid/Late from the original owner's standing (bottom third Early, top third Late); later seasons: generic round value; rounds FC doesn't ship → not tradeable. Picks have `redraftValue = 0`. |
| REQ-TR-04 | League type from `settings.type` (0 redraft, 1 keeper, 2 dynasty). Redraft: fairness on `redraftValue`, no picks, no toggle, everyone Contend. Dynasty/keeper: fairness on `dynastyValue`. |
| REQ-TR-05 | User Contend/Rebuild toggle, default from standings (top half Contend), persisted per league via `StorageService`. Partner direction inferred from standings (top half Contend). Standings = Contend lineup score rank. |
| REQ-TR-06 | Team score: Contend = lineup score on `redraftValue` (slots QB/RB/WR/TE/FLEX/SUPER_FLEX/REC_FLEX/WRRB_FLEX, most restrictive first, + 0.15 × top-N bench, N = flex-type slots). Rebuild = Σ `dynastyValue` × age factor (RB ≤24 1.15, 25–26 1.0, ≥27 0.7; WR/TE ≤25 1.15, 26–28 1.0, ≥29 0.75; QB ≤27 1.1, 28–32 1.0, ≥33 0.75; picks 1.1). Gain = (after − before) / before. |
| REQ-TR-07 | Fairness: consolidation premium `10000 × (Σ (v/10000)^1.5)^(1/1.5)` per side; fair if `|adjGet − adjGive| / max ≤ 10 %`; signed `fairnessPct` shown (positive = user receives more). |
| REQ-TR-08 | Generation in a Web Worker (`trade-engine.worker.ts`) with progress: every partner, 1-for-1 … 3-for-3 from each side's top 15 assets; roster limit (active roster = `roster_positions.length`, IR/taxi and picks excluded; reject if above max and above current); hard filters fair + user gain > 0 + partner gain > 0; score = 0.7 × user gain + 0.3 × partner gain; drop a trade when a strict-subset trade scores ≥ 95 % of it; top 5 per partner, top 25 overall ("All teams"). |
| REQ-TR-09 | 1–3 reasons per trade in priority: your slot upgrade, partner need, consolidation/depth, direction fit (rebuild: younger / adds a 1st; contend: lineup gain). |
| REQ-TR-10 | UI: league name, Contend/Rebuild toggle, partner filter (All teams + each owner), trade-deadline banner when the deadline week has passed, progress bar, trade cards (partner, You give / You get, fairness chip, both gains with arrows, reasons), empty state "No fair trades improve both teams right now." No untouchable locks or manual trade builder in v1. |
