# Requirements

## Player Alerts (AL)

News-style feed derived from Sleeper public data (no news API). Code:
`core/utils/player-alerts.util.ts` (pure logic), `core/state/player-alerts.store.ts`,
`features/home/player-alerts-card/`.

| ID    | Requirement |
| ----- | ----------- |
| AL-01 | On app load and whenever the selected league or user changes, take a **Roster Snapshot** (injury status, team, depth chart order) of the user's rostered players and persist it per league via `StorageService` (`draftAssistant.playerAlerts.<leagueId>`). |
| AL-02 | The first check for a league only stores a baseline and creates no alerts; the card explains this in its empty state ("Watching your roster since …"). |
| AL-03 | Injury status changes of rostered players create an alert (`Healthy` stands for no status). |
| AL-04 | Team changes of rostered players create an alert (`FA` stands for no team). |
| AL-05 | Depth chart order changes of rostered players create an alert, only when both the old and the new order are known (avoids off-season noise when Sleeper clears depth charts). |
| AL-06 | Players newly added to the roster have no baseline and produce no diff alerts until the next check. |
| AL-07 | Sleeper trending adds/drops (24 h, top 50 of each list) create alerts for the user's players (adds and drops) and for unrostered, active players with an NFL team at a **Position of Need** (adds only). |
| AL-08 | Position of Need: QB/RB/WR/TE with fewer rostered players than twice their dedicated starting slots (`SUPER_FLEX` counts as a QB slot; FLEX slots are ignored); if none qualifies, the single position with the lowest depth ratio. |
| AL-09 | A trending alert for the same player and direction is not repeated within 24 h. |
| AL-10 | Sleeper is checked at most once every 30 minutes per league (the players catalog is ~5 MB); between checks the stored feed is shown. Trending-list failures are ignored; other failures show an error state. |
| AL-11 | Alerts are kept 14 days (max 200 per league), newest first. |
| AL-12 | Home shows an "Alerts" card for the selected league: latest 10, "Show all" expands; each alert shows player, position/team, type icon, old → new, time detected; unread alerts are highlighted. |
| AL-13 | "Mark all as read" clears the unread state (persisted). |
| AL-14 | The Home nav item (sidebar and bottom nav) shows an unread-count badge (99+ cap). |
| AL-15 | No push or browser notifications. Alerts require a Sleeper user (username login); with a league ID only, the card asks the user to load leagues by username. |
