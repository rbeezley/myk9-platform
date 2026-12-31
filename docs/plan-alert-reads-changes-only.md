# "You're up" alerts: read only what changed (MYK9-3862)

> **Status:** Active

Approved by the owner 2026-12-31.

## Problem

After a score, the alert monitor (`hooks/useNotificationMonitor.ts`) reads every entry of each
watched class again from `view_authenticated_entry_results`. In the 150-user run (53001165013) that
was 923 calls and 121 s of 466 s of database time (26%, matched to the statement by call count).

## Approach

Keep the roster the monitor already holds, and after a live signal ask the server only for the
entries that changed, with `entry_results_delta` (MYK9-3264, live in production, already what sync
uses). The answer is rows of a view built directly on the monitor's view, so the same rows are
visible and the same columns are masked. No migration, no server change.

Not used: the synced copy on the phone. Alerts still come from a server answer requested after the
signal.

### When the whole class is still read (today's behaviour)

- first read after opening the app or changing account, and after a change to the watched dogs;
- return from the background, a live channel rejoining, the 30-second poll while channels are down;
- any failed read, an unscoped signal, a moved or deleted class;
- the changes call is missing or fails, returns a full page, or the kill switch is off;
- an entries signal named a class and the answer holds nothing new for it (a removed entry);
- at least once every 5 minutes for a class that keeps changing.

A phone that loses signal therefore rereads whole classes when it comes back.

### The one blind spot

The changes call cannot report an entry that was removed (soft-deleted by staff) and so vanished
from the view. The "nothing new for that class" rule catches a removal that arrives alone. A removal
in the same burst as a score in the same class is missed until the next full read, at most 5
minutes. Until then the removed dog is still counted ahead, so "You're up" can come one dog later
than the person chose. It cannot come for a result, a class or a dog the person may not see.

## Design

1. `notificationSnapshotSources.ts`: the full read also selects `updated_at`; add
   `fetchEntryChanges(showId, since)` over `readEntriesDeltaPage`.
2. Per show, `since` starts at the server's clock before the whole read and moves to the newest
   change applied, less the replica's 30-second overlap
   (`REPLICATION_INCREMENTAL_BUFFER_MS_HIGH_CHURN`). Server timestamps only, never the phone clock.
3. A pure merge: apply changed rows of the named classes only (replace by id, add, drop rows that
   moved out). Another held class waits for its own signal, and the mark does not move past a
   waiting change. An oversized answer reads the show whole, which sets a new mark. A row in a class
   not held goes through today's "does it now hold a watched dog" path.
4. The class row read stays as it is.
5. Feature flag `notificationChangesOnly`, default on. Off means today's reads.
6. New logic goes in sibling modules: the hook is already over 500 lines.

## Alternatives rejected

- **Read the synced copy.** No request at all, but only on screens that sync the show, and nothing
  today says that copy is whole and current. More to prove for an alert that must not be stale.
- **A new, smaller server function.** Always fresh with no blind spot, but it needs a migration and
  repeats the view's privacy rules in a second place.
- **Leave it.** The 100-user run passed; 150 failed only save time (1116 ms against 1000).

## Testing

- Unit: the merge (replace, add, move out, withdrawn, result release) and every full-read trigger
  above, assertion first.
- Parity: for each of "you're up", "class starting", "check in now" and "results posted", the same
  server changes produce the same notifications with the flag on and off.
- Signal loss: channel drop and rejoin, background and resume, a failed changes call.
- Existing monitor suites stay green; shuffled run of related tests.
- Local stack timing of the changes call against the class read (done, above).
- Real-browser walk on a local stack: change the ring order, see the alert, and see that only the
  changes call was made.
- Independent review (Codex).

## Measured before building

Local stack with the load fixture, through PostgREST, median of 60 calls:

| Request                       | Time     | Size       |
| ----------------------------- | -------- | ---------- |
| Whole read, 1 class (66 dogs) | 37-40 ms | 32 KB      |
| Whole read, 8 classes         | 49-52 ms | 250 KB     |
| Changes call, 1 to 8 rows     | 8 ms     | 3 to 25 KB |

A changes call that returns most of a show costs as much as a whole read and is far larger, so a
page of 200 rows or more is discarded and the named classes are read whole. The first mark is
therefore the server's clock before the whole read (`entry_results_changed_since`), not the newest
row held.

## Expected gain and release

Estimate, not measured: most of the 26%, not all of it. Only a new load run shows the effect on
score saves.

No migration, so it ships with a normal front-end deploy. Target merge by Monday January 11, ahead of
the January 18 cutoff. If it is not merged by then, it waits until after January 22.
