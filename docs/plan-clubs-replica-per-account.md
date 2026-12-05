# Clubs replica: rows kept per account

> **Status:** Active

Tracking: MYK9-2168 (items 1 and 3 of MYK9-2158). Item 2 of MYK9-2158, the slow Retry on a stalled club lookup, is already on `main` (`apps/myk9show/src/hooks/clubLookupDeadline.ts`, MYK9-2167).

This is a design for the owner to approve before any code. Four earlier patches on this path hit convergence stops (#4111, #4176, #4210, #4796). The owner's note of 2026-12-03 asked for a replication-core design (owner filtering on reads, cancelling in-flight syncs at sign-out, separate anonymous metadata) instead of another patch.

## The problem, in one paragraph

The clubs replica is one device-wide copy in IndexedDB. Whoever syncs last fills it, and every account on that browser reads it. So on a shared browser:

1. After a reload, a new account can reuse the previous account's incremental watermark, and miss a club it can see that has not changed since. **My Club** and the show wizard's **host-club picker** read the replica, so they miss it.
2. Rows the previous account could see (pending or unauthorized clubs, member-only clubs) stay readable to the next account until a sync prunes them.

## What changed since the last attempts

The replication core already solves this, for other tables. MYK9-1133 added **account-owned rows** to `@myk9/replication`. A table opts in with `usesAccountOwnedRows()`. It is live on entries, armbands, waitlist entries, show desk people and paperwork prints. For such a table:

- **Every row records the account that wrote it** (`ownerAuthUserId`), whether a sync or a local edit wrote it.
- **Every reader sees only its own account's rows.** `visibleRows()` in `ReplicatedTable` is the one place a read is narrowed. `get`, `getAll*`, `getConflictedRows`, `getAllLocalIds` and subscription emissions all go through it. An account that cannot be settled sees no rows. It never sees "someone's rows".
- **The watermark is tied to the account.** A sync stamps its metadata with `syncedByAuthUserId`. A sync by any other account (or by an account on a cache from before ownership) downloads in full.
- **A sync owns its rows from before the fetch.** The account is captured before the fetch, and every write, delete and stamp is pinned to it. A slow sync that finishes after sign-out writes rows the next account cannot read.
- **Stale cleanup only touches the syncing account's rows** (`removeStale(..., { ownerAuthUserId })`).
- **Unsent edits stay with their author.** The mutation queue holds another account's entries (`holdForPassOwner`) until that account signs back in. They are never uploaded under, or shown to, the next account.
- **Offline identity is settled from the persisted session** (`getCachedUserId`), so an offline cold boot still reads its own rows.

None of the four failed attempts used this. They each rebuilt part of it inside the clubs table or the clubs store, and Codex found the parts they missed.

## Design

Opt the clubs replica into account-owned rows, and make the clubs store's in-memory state follow the account. No migration, no server change, no new UI.

### 1. `ReplicatedClubsTable`

- Override `usesAccountOwnedRows()` to return `true`.
- Delete the in-memory principal tracking (`_lastPrincipalId`, `_principalKnown`, the `principalChanged` force). The account stamp replaces it, and it survives a reload, which the in-memory check did not.
- `reconcileVisibility` passes the syncing account to `cache.removeStale(liveIds, { ownerAuthUserId })`, so a prune only removes that account's rows.
- Keep the "no prune while anonymous" rule for now. Ownership makes it harmless either way, and removing it is not needed for these criteria.

How each earlier Codex finding is covered:

| Finding (attempt)                                               | Covered by                                                 |
| --------------------------------------------------------------- | ---------------------------------------------------------- |
| Cached rows served before the sync checks who owns them (#4796) | Readers filter by owner, online and offline                |
| Offline-created unsent rows kept through a wipe (#4796)         | The row is owned by its author; nothing is wiped           |
| In-flight sync at sign-out refills the replica (#4796)          | Its rows are owned by the account that started it          |
| Anonymous passcode sync advances the watermark (#4796)          | The stamp names the anonymous account; others sync in full |
| localStorage full wipes the replica (#4796)                     | No localStorage marker; the stamp is in IndexedDB metadata |
| A pull commits before its owner check (#4210)                   | Owner captured before the fetch, checked inside the write  |
| Unknown session keeps the old account's access (#4210)          | An unsettled account sees no rows                          |
| Other tabs share IndexedDB but not the fence (#4210)            | The filter is per read, from that tab's own session        |
| Restricted rows written into the device-wide replica (#4111)    | They are, but only their owner can read them               |

### 2. `clubStore`

The store keeps two module-level flags and a list in memory. They must follow the account too.

- `clubSessionIsFresh` becomes "fresh for account X". `ensureClubsReady` reads the current account and treats a different account as not fresh.
- `clubSyncInFlight` is keyed by the account that started it. A result for a different account than the current one does not mark anything fresh.
- On an account change, the store clears `clubs`, sets `clubReadiness` to `'loading'`, and reloads from the replica (which now returns only the new account's rows). This uses the same boundary hook pattern as `useClearQueryCacheOnAccountChange` and `useResetSavedViewsOnAccountChange`: compare `user.id` after `authReady`, the first value is a baseline, a token refresh is not a change.
- An unsettled account is its own state: `ensureClubsReady` returns `'unavailable'` with no clubs, never an empty "you have no clubs".

### 3. Browse (item 3)

Guests already read Browse from the server only (MYK9-747). A signed-in viewer reads the replica, which after this holds only rows that viewer's own sync wrote, so Browse shows only clubs that viewer can see. No change to `useBrowseClubsData` beyond what the store does.

## Decisions for the owner

**D1. A club two accounts can both see is stored once.** Rows are keyed by club id, not by account and id. When account B syncs a club A also sees, B takes the row. Account A loses that club **offline** until A syncs online again (A's next online sync downloads in full, because B's stamp is on the metadata).

- (a) **Accept it (recommended).** Shared browsers are staff and demo machines; online, nothing is lost. It is how entries and armbands already behave.
- (b) Key rows by account and id in the core. A storage-layout change for every owned table, much bigger than this issue.

**D2. Club rows already on devices have no owner.** After the deploy they are invisible to everyone until that device's first online sync, which downloads them again in full. Show pages that print a club's name from the replica (show-day data, the landing page) would show no club name offline until then.

- (a) **Deploy after the mock shows (recommended),** and make sure each show-day device opens the app online once before going offline. Pre-launch there are no real users.
- (b) Deploy now and accept the gap on any device that goes offline before syncing.

**D3. A previous account's unsent club edits.** The queue already holds them for their author, and they upload when that account signs in again.

- (a) **Rely on that (recommended).**
- (b) Also block the account switch while club edits are unsent, as the 2026-11-19 design proposed. That adds a sign-out guard for one table, which the other owned tables do not have.

## Not in scope

- The shows, trials, classes and judge-assignment replicas have the same boundary (comment of 2026-11-19 on MYK9-2168). They can opt in the same way later. That needs its own issue, because draft shows and show-day reads have their own offline rules.
- Club fields the show store copies onto shows (`showStore.ts` subscribes to clubs). After this, the copy only ever comes from the current account's rows, but shows already hydrated stay until the next hydrate. That follows the shows replica, above.

## Phases

**Phase 1: table and store (one PR, after approval).**
`ReplicatedClubsTable`, `clubStore`, the account-change hook. No other file should need to change; if one does, stop and say why.

**Phase 2: testing.**

Unit (vitest, `apps/myk9show`):

- Account A syncs clubs X and P (P pending, visible to A only). Sign in as B, reload (new table instance, same IndexedDB): B reads neither X nor P before its sync, then reads X after it. P never appears to B.
- B's first sync is full even though A's watermark is newer than X's `updated_at` (the watermark case of criterion 1).
- A sync started by A that finishes after B signs in: B reads none of its rows, and the store is not marked fresh for B.
- An anonymous passcode sync does not change what a signed-in account reads or how it syncs next.
- A's unsent club edit is not visible to B and is not uploaded under B.
- `reconcileVisibility` under B removes none of A's rows.
- Offline cold boot with a persisted session reads that account's rows; with no settled account, `ensureClubsReady` is `'unavailable'` with no clubs.
- `clubStore`: freshness and the in-flight sync are per account; an account change empties `clubs` and reloads.

Existing suites that must stay green: `ReplicatedClubsTable*.test.ts`, `ReplicatedClubs.paging.test.ts`, `clubStore.readiness.test.ts`, `useClubDetailData*`, `useBrowseClubsData*`, the replication package's account-ownership suites.

End to end: one Playwright spec in the existing clubs area. Club admin with a pending club signs in, signs out, and a second account signs in on the same browser after a reload. The second account's My Club and host-club picker list its own clubs, and the pending club appears nowhere. Added to `playwright.ci.config.ts` and `docs/qa/e2e-suite-map.md`.

Review: Codex (independent tier) on the PR, round cap and convergence rule as usual.

## Acceptance criteria (from MYK9-2168)

- After a reload on a shared browser, a newly signed-in account's My Club and the host-club picker show every club that account can see, with no restricted rows left visible to the next account.
- Browse does not show clubs the current viewer can't see.
