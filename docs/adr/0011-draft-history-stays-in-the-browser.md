# 11. Draft history stays in the browser

Date: 2027-01-01

To tell what a manager will pick, the app reads the finished drafts of everybody in the draft
directly from Sleeper and keeps them in IndexedDB on the user's device. FF-DA has no backend, and
the drafts belong to other people who never used the app, so nothing about them is collected in one
place.

- **Stored for good**: a finished draft does not change, so it is loaded once. Only the lists of
  drafts are checked again, once a day.
- **The whole draft is stored**, not only the picks of the managers in question. A habit is a
  difference from the others, and the next league often shares managers with this one.
- **Compact**: rows without field names, with only what a habit can use: pick, manager, player, and
  the position, team and rookie status at that time. No user names.
- **The user can delete it**, and a browser without IndexedDB loads it on each visit.

## Considered Options

- **localStorage**: about 5 MB for the whole app. 82 drafts with 12,800 picks are several MB as
  Sleeper sends them, and a full storage would also lose the user's own settings.
- **Daily sync into the repo**, like the ranking sources: the repo is public, and it cannot know the
  leagues of a user.
- **A server with a shared cache**: faster for the second user of a league, but it would collect data
  about people who did not agree, and it has to be run and paid for.

## Consequences

- The first opening of a draft takes some seconds and about 150 to 250 requests. Each device loads
  for itself.
- A change of the stored shape needs a new database version.
