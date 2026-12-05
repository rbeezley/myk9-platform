# Clubs replica: rows kept per account

> **Status:** Active

Tracking: MYK9-2168 (items 1 and 3 of MYK9-2158). Item 2 of MYK9-2158, the slow Retry on a stalled club lookup, is already on `main` (`apps/myk9show/src/hooks/clubLookupDeadline.ts`, MYK9-2167).

The owner approved this design and its decisions on 2026-12-05 (decision cards in the project thread, recorded on MYK9-2168). Four earlier patches on this path hit convergence stops (#4111, #4176, #4210, #4796). The owner's note of 2026-12-03 asked for a replication-core design (owner filtering on reads, cancelling in-flight syncs at sign-out, separate anonymous metadata) instead of another patch.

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
- `reconcileVisibility` passes the syncing account to `cache.removeStale(liveIds, { ownerAuthUserId })`, so a prune only removes that account's rows. The account is settled before the id read and checked again after it; if it changed, nothing is pruned.
- Before each download, hand back ownerless rows that this account has unsent work on (`adoptOwnerlessRowsWithQueuedWork`, a core method). A club edit queued before the upgrade is stored without an owner, so even its author could not read, rebase or resolve it. A row moves only if every queued mutation on it, pending or failed, is this account's; otherwise it stays ownerless.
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

### 1b. Scope after Codex round 4 (owner decision, 2026-12-05)

Rounds 2 to 4 kept finding gaps when **another tab** signs a different account in while this tab is part way through a read or a save. The round-3 restructure added a core check that refused a queued edit across accounts; round 4 showed it also refused a legitimate seeded entries status change. The owner chose to narrow the scope:

- **Accepted limit:** a sign-in in another tab during a club save in this tab is not guarded. The core check is removed. A queued edit's row still takes its owner from its mutation's author (round 2), so a switch after the stamp cannot relabel the row.
- **Accepted limit (widened after Codex round 5, owner decision):** another tab switching accounts and back (A to B to A) during one slow clubs download. Each download page uses the shared client, so a page could be read as B and cached for A. It needs two switches in another tab inside one pull.
- **Every sign-in downloads in full (simplified after Codex round 6).** Any notification that names an account, the first one of a page load included, asks the replica for a full download (`requestFullSync`). A membership granted while the account was away need not move the club's `updated_at`, and an OAuth return is a fresh page, so tracking "who was here last" kept missing cases. Clubs are a small table, so one full read per sign-in is the simpler rule.
- **"Fresh" needs this epoch's successful read.** A good download followed by a failed local read reports `unavailable`, not `fresh`; any failed read clears the epoch's fresh flag, and the fresh fast path also requires the read it just made to have succeeded.
- **Boot identity matches `useAuth`.** Before the first notification, the viewer comes from `resolveGetSessionUser(session, error)`: a network-class failure keeps the persisted user, a definitive auth error is nobody.
- **Kept:** the clubs store reads `getAllClubs(account)` for the account it shows clubs to, and a signed-out or unresolved viewer is shown no clubs.
- **Downloads need a live session for the same account.** `ReplicatedClubsTable.sync` refuses to download when the live session's user is not the account the replica would stamp. An expired token leaves the persisted account for offline reads, but the client then reads as anon, and a pull would stamp the account's replica complete with only public clubs.
- **The first auth notification starts an epoch,** so a read begun at boot, before auth named anyone, publishes nothing once the viewer is known.
- **Pre-upgrade recovery** reads only this table's queue entries (the `tableName` index).

### 2. `clubStore`

The store keeps a copy of the clubs in memory, and a freshness flag and an in-flight sync beside it. They follow the account through an **account epoch**:

- The store listens to Supabase's auth notifications itself, at module load, with the same identity `AuthContext` renders (`resolveSessionUser`: only `SIGNED_OUT` ends a session, MYK9-1992). The first answer is a baseline; a token refresh for the same id is not a change.
- On a change it starts a new epoch and empties `clubs` and sets `clubReadiness` to `'loading'` synchronously, inside the notification. React renders the new identity only after that, so no render hands the previous account's list to the next one. The refresh for the new account is deferred one tick, because a Supabase call made inside an auth notification can wait on the lock that notification holds.
- `loadClubs` captures the epoch before its read and publishes nothing if the epoch changed by the time the read returns.
- A replica change notice no longer publishes the rows it carries (they were read for whoever was signed in when it was raised). It re-reads through `loadClubs`.
- "Fresh" is stored as the epoch it is fresh for. The in-flight sync is tagged with its epoch: a sync started for an earlier account marks nothing fresh, and a caller that waited on it waits again for the current account's own refresh.
- Signing out (`SIGNED_OUT`, or a known signed-out viewer) settles readiness as `'unavailable'` locally and starts no sync, since a sync with no account is refused and would log a failed refresh for an ordinary sign-out.
- An unsettled account reads no rows and cannot sync (the engine refuses), so `ensureClubsReady` ends `'unavailable'` with no clubs, never "you have no clubs".

### 3. Browse (item 3)

Guests already read Browse from the server only (MYK9-747). A signed-in viewer reads the replica, which after this holds only rows that viewer's own syncs wrote, so another account's clubs never appear.

**Bounded exposure, documented (criterion 2's second branch).** A returning account that loses access to a club (its membership lapses, or the club's authorization is revoked) can still see that club's row it cached while it had access, until its next visibility scan: at most one hour online (the id-scan cadence, MYK9-1302), and while offline until the next online scan. Only that same account sees it, and only what it already saw. An incremental pass has no signal for a row that left `clubs_select`; the scan is what removes it.

### 4. Passcode (anonymous) sessions

A ringside passcode session is a Supabase anonymous user with its own id, so to this replica it is one more account. Moving between a passcode session and a signed-in account on one browser is an account switch: the next account downloads in full, and a clean club row both can see moves to whichever synced last (D1). The "no prune while anonymous" rule stays; ownership makes it harmless either way.

## Owner decisions (2026-12-05)

**D1. A club two accounts can both see is stored once. Accepted.** Rows are keyed by club id, not by account and id. When account B syncs a club A also sees, B takes the row, and A loses that club offline until A syncs online again (A's next online sync downloads in full, because B's stamp is on the metadata). Keying rows by account and id would change storage for every owned table.

**D2. Deploy with the next regular deploy.** Club rows already on devices have no owner, so they are invisible to everyone until that device's first online sync, which downloads them again in full. Show pages that print a club's name from the replica show none offline until then.

**D3. A previous account's unsent club edits stay queued for their author.** The queue holds them (`holdForPassOwner`) and uploads them when that account signs in again. No sign-out block.

**D4. A club one account edited offline is missing for the next account until that edit uploads. Accepted.** The engine does not overwrite another account's unsent row (`existing.isDirty && !ownRow`), and with one row per club there is no slot for B's server copy. So if A edits a shared club offline and B signs in before it uploads, B's lists lack that one club until A signs back in and the edit uploads.

## Not in scope

- The shows, trials, classes and judge-assignment replicas have the same boundary (comment of 2026-11-19 on MYK9-2168). They can opt in the same way later. That needs its own issue, because draft shows and show-day reads have their own offline rules.
- Club fields the show store copies onto shows (`showStore.ts` subscribes to clubs). After this, the copy only ever comes from the current account's rows, but shows already hydrated stay until the next hydrate. That follows the shows replica, above.

## Phases

**Phase 1: table and store (PR #4859).**
`ReplicatedClubsTable`, `clubStore`, the account-change hook. No other file should need to change; if one does, stop and say why.

**Phase 2: testing.**

Unit (vitest, `apps/myk9show`):

- `ReplicatedClubsTable.accountBoundary.test.ts`: A syncs a shared club and A's pending club; after a reload (new table instance, same IndexedDB) B reads neither, B's first sync is full and fetches a B-only club older than A's watermark, and A's pending club never appears to B. B's visibility prune removes none of A's rows. An account change during the id read prunes nothing. A's unsent local edit is not readable by B. No settled account reads no clubs. (Three of these fail with the opt-in turned off.)
- `clubStore.accountBoundary.test.ts`: reads name the store's own account; a read begun at boot publishes nothing once auth names someone else; a signed-out viewer is shown no clubs even with rows in the replica; an account change empties the list synchronously; a read started for A that finishes after B signed in publishes nothing; a change notice re-reads instead of publishing its rows; fresh for A does not skip B's refresh; A's in-flight sync does not mark B fresh, and its waiting caller gets B's clubs; a token refresh for the same account changes nothing.
- Core (`packages/replication`): `ReplicatedTable.queuedOwner.test.ts` (an account switch between the mutation stamp and the row write leaves the row with the mutation's author; a later switch cannot relabel the row) and `ReplicatedTable.adoptOwnerless.test.ts` (an ownerless row with only this account's pending or failed edit is handed back; one with another account's or a legacy mutation, or with none, is not).
- `ReplicatedClubsTable.test.ts`: with no live session (an expired token) nothing is downloaded or pruned.
- The existing transition tests in `ReplicatedClubsTable.test.ts` and `ReplicatedClubsTable.idScan.test.ts` now switch the account the table reads (they used to switch only the session the old in-memory check read) and still expect a full download.

Existing suites that must stay green: every test that imports the clubs table or store (`pnpm vitest related src/store/clubStore.ts src/services/replication/ReplicatedClubsTable.ts --run`) and the replication package's account-ownership suites.

No new Playwright spec in this PR: the boundary is in the table and the store, which the unit tests drive with a real IndexedDB.

Review: Codex (independent tier) on the PR, round cap and convergence rule as usual.

## Acceptance criteria (from MYK9-2168)

- After a reload on a shared browser, a newly signed-in account's My Club and the host-club picker show every club that account can see, with no restricted rows left visible to the next account.
- Browse does not show clubs the current viewer can't see.
