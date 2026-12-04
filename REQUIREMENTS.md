# Requirements

## Player Comparison (PC)

- **REQ-PC-01** Player cards on the Players page and the Draft page player list show a
  Compare toggle that adds/removes the player from the Compare selection.
- **REQ-PC-02** The Compare selection lives in the root-provided `CompareStore`, survives
  navigation between Players and Draft, and is persisted to localStorage
  (`draftAssistant.compareSelection`) via `StorageService`. Before the Compare view opens,
  selected snapshots are refreshed with the current page's data (non-null values win).
- **REQ-PC-03** At most 4 players can be selected. Selecting a 5th drops the oldest
  selection and shows a snackbar naming the removed player.
- **REQ-PC-04** A floating "Compare (n)" bar (with "Clear") appears at the bottom of the
  Players and Draft pages when ≥ 2 players are selected. "Clear" empties the selection.
- **REQ-PC-05** The Compare view is lazy-loaded and opens as a bottom sheet on mobile
  (≤ 767px) and as a dialog on desktop. Players can be removed individually from the view.
- **REQ-PC-06** Rows: position, team, age, bye week, injury (always shown), plus every
  available source value/rank (KTC, FantasyCalc, Flock, Sleeper, consensus), tiers,
  ADP (FantasyPros, FFC), WCS, efficiency, rookie/college metrics, Sleeper 24h trending
  adds and FantasyCalc 30-day trend. Rows without data for any selected player are hidden.
- **REQ-PC-07** The best value per row is highlighted (ties all highlighted; no highlight
  when fewer than two values exist, all values are equal, or the row has no direction such
  as team/bye/injury). Lower is better for ranks, tiers, ADP, age and breakout age.
- **REQ-PC-08** On narrow screens the table scrolls horizontally with sticky row labels
  and a sticky player header row.
