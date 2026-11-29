# Replication sync: fewer device reads per pass, and a calmer reconnect

> **Status:** Active

Issues: MYK9-2578 (two IndexedDB transactions per downloaded row), MYK9-2579 (a scoped sync reads the whole local table), MYK9-2595 (a reconnect starts three bursts at once; split from MYK9-2581). All three were found by the performance audit of 2026-11-28 by reading the code. None was profiled on a device. Each issue says "design first", so this plan comes before any code.

## What exists today, and why

**The per-row lookup (MYK9-2578).** `syncReplicatedTable.ts:238` awaits `table.getReplicatedRowIncludingOtherAccounts(id)` once for each remote row. The call reads the row in one transaction, then opens a **readwrite** transaction to bump `lastAccessedAt` and `accessCount` (`ReplicatedTable.ts:554-597`). The lookup reads rows that belong to other accounts on purpose. MYK9-1133 (#2963) made a show's cached rows belong to the account that synced them, and the sync loop must still see another account's **unsent** row so it can keep it. That is the `heldBackIds` path at lines 239-244. The access-stat write re-reads the current row inside its own transaction. This is the fix for finding C3 of the July 2026 replication audit: the earlier version wrote a stale copy back and reverted a score save that landed in between.

**The whole-table read (MYK9-2579).** `getLocalRowsForScope` and `getAllRowsForScope` (`syncReplicatedTable.ts:62-75`) pass `undefined` to `getAllOrThrow` whenever an adapter defines `filterLocalRows`, then filter in JS. Six adapters define it (entries, classes, trials, dogs, shows, paperwork prints). One pass calls these helpers at lines 132, 191 (full sync), 325 (empty-scope proof), 364 (short-replica check) and 457 (over-replica re-check). MYK9-774 made them `OrThrow`: a failed device read must fail the sync, never count as an empty scope. Index reads already exist: `getByShowWithStatus` and `getByTrialWithStatus` (`ReplicatedTableQuery.ts:63-101`).

**The reconnect (MYK9-2595).** Three things happen when the device comes back online:

- `queryClient.ts:98` uses `refetchOnReconnect: 'always'`. `git log -S` traces it only to the dead-code sweep, MYK9-328 (#1990), which moved it, so no decision record exists for `'always'`.
- `ReplicationSyncProvider.tsx:631-646` starts a sync pass at once and marks realtime as reconnected (MYK9-1301). **That pass also uploads the queued scores** (`syncReplicatedTable.ts:125`, `uploadPendingMutations`).
- `useRbacLifecycle.ts:250` refreshes permissions on `online`, so roles held from the cache go live promptly (MYK9-200).

## Proposed shape

**A. One read of the scope's existing rows per sync, readonly, with no access-stat writes (MYK9-2578).**

- Before the loop, read the scope's stored rows (envelopes, all accounts) through B's engine reader in one readonly transaction, and build `Map<id, ReplicatedRow>`.
- **A map miss is not proof of a new row.** A row can move scope, for example a class that changed trials: its cached row sits under the old trial's index key while the remote row arrives in the new trial's fetch. Treating it as new would bypass dirty-row reconciliation and foreign-owner bookkeeping, and `batchSet` skipping the write would not tell the caller the download is incomplete. Every remote id the map does not hold is therefore resolved by primary key, in one batched readonly `get` per page of ids, whichever index built the map.
- A sync is not a user reading a row, so it bumps no access stats. This covers every bookkeeping read the pass makes, not only the loop:
  - `anyRowNotOwnedBy` (the taken-over check after `batchSet`). It keeps running **after** the write, and becomes one readonly read.
  - The class and trial tombstone checks.

  Otherwise a second account opening a fully cached show would still pay two transactions per row.

This read is earlier than today's per-row read. It widens a window that already exists; it does not add a new one:

- Today the per-row read also happens before `batchSet`.
- `batchSet` re-reads each row inside its own readwrite transaction and skips a row that is dirty (`ReplicatedTableBatch.ts:88-96`) or that holds a newer server version (`shouldKeepNewerRowInTx`).
- A score saved after the pre-read is therefore still protected at the write.
- The dirty-row branch (`reconcileDirtyRemoteRow`, `mergeDirtyRow`) keeps its own transactions, unchanged.

**Which syncs pay today.** A cold first open does not: `getReplicatedRowIncludingOtherAccounts` returns on a miss before it opens the access-stat write. The 3,000-transaction case is a **warm** replica: the 24-hour self-heal, a partial replica, or a second account taking over a cached show.

**Ordinary reads (`get()`) are left alone in this change.** Their access-stat write is the C3-fixed path, it has a test, and it is one write per user read, not per synced row. Batching or sampling those writes would change eviction behaviour, so it is a separate question, and this plan does not raise it.

**B. Scope reads by index, once per pass where safe (MYK9-2579).**

- **A new engine-only reader.** `getBy*WithStatus` cannot serve the engine. It applies `visibleRows()` and `presentRows()` and returns `row.data`, which drops `ownerAuthUserId`, `isDirty` and the version fields that the emptiness proof and A's map need. B adds an engine-only reader, `readScopeEnvelopesOrThrow(index, value)`, that returns stored envelopes for every account and throws on a failed read (MYK9-774). The engine applies visibility and the own-account filter to its data view itself.
- An adapter may declare `localScopeIndex: 'show' | 'trial'`. When it does, `getLocalRowsForScope` and `getAllRowsForScope` read through that reader.
- **The adapter's remaining predicate still applies after the indexed read.** `ReplicatedTrialsTable` filters on `showId` **and** `!deletedAt`. The show index also returns a retained tombstone, which the server count excludes; without the predicate that would mask a missing active trial or force a full sync every pass. `filterLocalRows` therefore stays as a post-filter on indexed adapters, and it is the whole read only for adapters no index answers.
- Which call sites reuse the line-132 read and which re-read:
  - **Line 191 reuses it.** `cleanServerVersions` only needs the scope's ids at fetch time.
  - **Line 325 re-reads (P1).** The emptiness proof must see rows another sync cached during the count and fetch. Otherwise a zero-row response over a scope another pass just filled skips `verifyScopeEmpty`, and `runStaleCleanup` can delete those rows (they were written before `fetchStartedAt`). This re-read goes through the index too.
  - **Lines 364 and 457 re-read**, because they run after the pass's own writes. They read through the index.
- **The cleanup scan is exempt, and is named as such.** On a full sync, `staleCleanupKeepIds` reads the whole table (`getAllWithStatus` / `getAllWithStatusOwnedBy`) to protect rows outside the scope. That protection is the point of the read, so B leaves it alone and says so in the test. A scope-bounded delete that keeps the protection is a separate design, filed only if the measurement shows that scan matters.

**C. Reconnect (MYK9-2595): stale queries only, and collapse flaps, without delaying the score upload.**

- `refetchOnReconnect: true` refetches only stale queries. Check MYK9-365 (a cold offline boot pauses queries instead of erroring them): it uses `onlineManager`, not this flag. A test pins both behaviours.
- The reconnect sync pass stays **immediate on the first reconnect**, because it carries the score upload. Repeat reconnects within `UNTARGETED_PASS_MIN_GAP_MS` (15 s) of the last pass collapse into **one trailing deferred pass**, via the scheduler's existing `requestDeferred`. A repeat is never dropped: a score queued during a later outage must ride the trailing pass.
- This differs from the issue's suggestion ("send the reconnect pass through the scheduler's minimum gap"). Applied to every reconnect, that would hold a judge's queued scores back by up to 15 s after signal returns.
- The RBAC refresh on `online` stays. It is one request, and MYK9-200 depends on it.

## The do-nothing, delete or link options, weighed

- **Do nothing.** No device was profiled. Venues are not flooded with requests today, and Phase 3 of `docs/plan-show-day-db-load.md` already shipped the cadence work. The risk this plan targets is a score save waiting behind about 3,000 serial transactions during a warm full sync of a 1,500-entry show: the 24-hour self-heal, a partial replica or an account takeover. It is plausible on a low-end phone at a show and cheap to measure. **Recommendation:** measure first.
  - fake-indexeddb is enough for the **transaction count**. It does not model phone storage latency, so it does not decide the ship question.
  - The **latency gate** is measured on a representative phone (the Windows PC's Antigravity walk, or a real Android device), cold and warm, with a 1,500-row replica: the commit time of a `set(..., isDirty)` during the sync.
  - Ship A only if the warm figure is visible, more than about 250 ms.
- **Delete.** Removing eviction would drop the access-stat writes entirely. The issue marks that out of scope, and quota pressure on phones is real (MYK9-1356).
- **B** is low-risk and needs no measurement to justify it. Classes sync once per trial, so a 10-trial show reads the whole classes table 20 or more times per pass.
- **C** is a one-line flag change plus a leading-edge throttle.

## Order and size

Three PRs, one per section:

1. B: scope by index. This is the engine change, and A builds on its single read.
2. A: the per-row lookup from the map.
3. C: the reconnect.

None needs a migration.

## Testing

- **A:**
  - fake-indexeddb with a spy on `db.transaction`: a warm sync of N rows opens a count of transactions that does not grow by 2 per row. Same-account sync and a second-account takeover of a cached scope are both measured.
  - A row that moved scope (a class whose trial changed) is still found by primary key and reconciled.
  - The C3 race test passes unchanged, and the foreign-unsent-row test still holds the row back.
  - Device latency, cold and warm, is recorded on MYK9-2578.
  - `verify:offline` (score a dog offline during a full sync, reload, reconnect) runs on the Windows PC.
- **B:**
  - The underlying index and store reads are instrumented (not only `getAllOrThrow(undefined)`) to assert that a scoped incremental sync of entries, classes or trials makes no unscoped read. The full-sync cleanup scan is asserted as the one named exemption.
  - The MYK9-774 failed-read test still throws.
  - Other accounts' rows are still included in the emptiness proof.
  - A cache fill between the initial read and an empty server response is not deleted (P1).
  - Coverage holds with a retained trial tombstone.
  - The time of a scoped classes pass is recorded before and after, with 2,000 classes on the device.
- **C:**
  - One reconnect: no refetch of a fresh query, and one immediate pass.
  - A burst: one immediate pass and exactly one trailing pass. A score queued after the first pass is uploaded by the trailing pass.
  - The MYK9-365 test passes.
  - Request counts are recorded on the next load rehearsal (MYK9-126).

## Review stop (Codex round 2): restructure recommendation

Two Codex rounds found 8 and then 6 design gaps in A and B. Most of round 2's are in the shape that round 1's fixes introduced, which meets the convergence rule. So this plan stops here instead of taking a third patch round.

The open risks from round 2, none of them designed yet:

- **Entries' `presentRows()`.** It excludes `_deletedIds`. An indexed coverage view must apply the table's presentation hook, or a deleted entry's cached envelope masks a missing active one.
- **A pass with no scope value.** The classes and trials adapters treat an empty scope as "all rows". The index may be chosen only for a concrete scope value.
- **Adapter bookkeeping reads that write access stats.** `savedHideCounts`, `cachedTimeLimitRules` and `withUnsentEdits` on the class enrichment failure and retry paths, and the entries' `afterSuccessfulSync` deletion guards.
- **Scans B's test must tell apart from scope reads.** `repairStuckPendingFlagsOnce` (the first sync of a page session), `staleCleanupKeepIds`, and `removeStaleEntries`, which re-reads inside its delete transaction.
- **C's trailing pass.** It must survive a hidden tab: the scheduler's `fire()` drops a deferred request while the tab is hidden, so a score queued in a second outage would wait for another trigger.
- **A's latency gate.** It needs a physical phone. A mobile profile on the PC still commits to PC storage. Until a phone is measured, the gate is recorded as unmeasured.

**Recommendation (restructure, deferral first):**

1. **Defer A and B** until a physical-phone measurement shows a score save waiting behind a warm full sync. The engine change touches six adapters and has more edge cases than its unmeasured benefit justifies before launch.
2. **Build C narrowly.** Ship only `refetchOnReconnect: true` now: one line, with the MYK9-365 test. Leave the reconnect sync pass immediate, as it is today, which keeps the score upload and drops the flap-collapse (and with it the hidden-tab risk).
3. Or **do nothing** on all three.
