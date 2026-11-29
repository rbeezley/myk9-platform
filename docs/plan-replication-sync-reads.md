# Replication sync: fewer device reads per pass, and a calmer reconnect

> **Status:** Active

Issues: MYK9-2578 (two IndexedDB transactions per downloaded row), MYK9-2579 (a scoped sync reads the whole local table), MYK9-2595 (a reconnect starts three bursts at once; split from MYK9-2581). All three were found by the performance audit of 2026-11-28 by reading the code. None was profiled on a device. Each issue says "design first", so this plan comes before any code.

## Where it landed (owner decisions, 2026-11-29)

The round-3 review hit the convergence stop. The owner restructured the plan section by section. The sections below keep the design as reviewed, for the record.

- **B shipped.** #4611 merged at 316867bb9c, and MYK9-2579 is Done. As built: entries, classes and trials declare `localScopeIndex`. A scoped pass reads `getByShowOrThrow` / `getByTrialOrThrow`, or the new `getByIndexOrThrowIncludingOtherAccounts`, with `filterLocalRows` kept as a post-filter. Unscoped passes and the three protective whole-table scans are unchanged. The owner waived the 2,000-class timing: no device will hold that many classes soon.
- **C was narrowed to the `refetchOnReconnect` change, then dropped.** #4610 was closed unmerged and MYK9-2595 is Canceled. Three review rounds each broke the previous rule's premise. The last broke it this way: after a cold offline boot, `'online'`-mode queries can answer from the replica and look fresh, so a stale-only rule skips them on the recovery reconnect. `refetchOnReconnect: 'always'` stays. The upload and flap-collapse parts were never built. Revisit only with numbers from the A measurement.
- **A is measured before anything is built.** MYK9-2578 carries `needs:operator`: take the physical-phone figure described in "The latency figure needs a physical phone" first. Build A only if the stall is real.

## What exists today, and why

**The per-row lookup (MYK9-2578).** `syncReplicatedTable.ts:238` awaits `table.getReplicatedRowIncludingOtherAccounts(id)` once for each remote row. The call reads the row in one transaction, then opens a **readwrite** transaction to bump `lastAccessedAt` and `accessCount` (`ReplicatedTable.ts:554-597`). The lookup reads rows that belong to other accounts on purpose. MYK9-1133 (#2963) made a show's cached rows belong to the account that synced them, and the sync loop must still see another account's **unsent** row so it can keep it. That is the `heldBackIds` path at lines 239-244. The access-stat write re-reads the current row inside its own transaction. This is the fix for finding C3 of the July 2026 replication audit: the earlier version wrote a stale copy back and reverted a score save that landed in between.

The bump mostly does nothing lasting. `batchSet` rebuilds every row it writes with `lastAccessedAt: Date.now()` and no `accessCount` (`ReplicatedTableBatch.ts:141-150`), so the loop's bump is overwritten moments later. It survives only on rows the write skips.

**The whole-table read (MYK9-2579).** `getLocalRowsForScope` and `getAllRowsForScope` (`syncReplicatedTable.ts:62-75`) pass `undefined` to `getAllOrThrow` whenever an adapter defines `filterLocalRows`, then filter in JS. Six adapters define it (entries, classes, trials, dogs, shows, paperwork prints). One pass calls these helpers at lines 132, 191 (full sync), 325 (empty-scope proof), 364 (short-replica check) and 457 (over-replica re-check). MYK9-774 made them `OrThrow`: a failed device read must fail the sync, never count as an empty scope. Both helpers go through `presentResult` (`ReplicatedTable.ts:1336`, `1388-1401`), so a table's `presentRows` hook already shapes them. Index reads already exist: `getByShowOrThrow` and `getByTrialOrThrow` (`ReplicatedTable.ts:1409-1421`, `ReplicatedTableQuery.ts:86-101`).

**The reconnect (MYK9-2595).** Three things happen when the device comes back online:

- `queryClient.ts:98` uses `refetchOnReconnect: 'always'`. `git log -S` traces it only to the dead-code sweep, MYK9-328 (#1990), which moved it, so no decision record exists for `'always'`.
- `ReplicationSyncProvider.tsx:631-646` starts a sync pass at once and marks realtime as reconnected (MYK9-1301). **That pass also uploads the queued scores** (`syncReplicatedTable.ts:125`, `uploadPendingMutations`). Nothing else does: a score queued offline skips its auto-upload (`MutationUploadRunner.ts:95-101`) and waits for this pass.
- `useRbacLifecycle.ts:250` refreshes permissions on `online`, so roles held from the cache go live promptly (MYK9-200).

## Proposed shape

One new engine primitive serves A and every sync-time bookkeeping read. B reuses readers that exist. C adds no scheduler state.

**The primitive: an untracked batch read.** `ReplicatedTableBatch.peekRows(ids)` reads each id by primary key in **one readonly transaction** and bumps nothing. It is `cleanServerVersions` (`ReplicatedTableBatch.ts:173-191`) without the filter, except that it **throws** on a failed read, as today's `db.get` does. `ReplicatedTable` exposes it twice, mirroring the two readers it replaces:

- `peekReplicatedRowsIncludingOtherAccounts(ids)`, for `getReplicatedRowIncludingOtherAccounts`.
- `peekReplicatedRows(ids)`, which applies `visibleRows()`, for `getReplicatedRow` and `get()`.

Both return raw envelopes, like `get()`: no `presentRows`. That matters for the entries guard below, which must see a deleted entry that `presentRows` hides.

**A. Every sync-time row lookup goes through the primitive (MYK9-2578).**

- **The loop.** After the fetch, one `peekReplicatedRowsIncludingOtherAccounts` over every remote id builds `Map<id, ReplicatedRow>`. The loop at line 238 reads the map. Every remote row is looked up by key, so a row that moved scope (a class whose trial changed) is found exactly as today. Round 1's scope-map design, with its "a miss is not a new row" branch, is dropped.
- **Rows the map shows dirty are re-read** (one `peek` of that id) just before their branch runs. Today the read sits right before that branch; this keeps it there for the only rows whose branch writes from the read. `reconcileDirtyRow` and `markConflict` also re-check the row version in their own transactions (`ReplicatedTable.ts:1150-1169`, `ReplicatedTableConflict.ts:13-19`).
- **Clean rows** keep today's protection at the write. `batchSet` re-reads each row in its readwrite transaction and skips one that is dirty (`ReplicatedTableBatch.ts:88-96`) or holds a newer server version (`shouldKeepNewerRowInTx`). The read-to-write window is the same as today's, since today's per-row reads also all happen before `batchSet`.
- **Engine bookkeeping.** `anyRowNotOwnedBy` (`rowOwnership.ts:10-20`) still runs after the write, as one `peek`.
- **Adapter bookkeeping.** Each sync-time read below moves to the primitive. Each is confirmed in the code:
  - Classes, enrichment failure on weak Wi-Fi: `savedHideCounts` (`ReplicatedClassesTable.ts:770-776`, a `get()` per class after a hide-count failure) and `cachedTimeLimitRules` (`:841-848`, reached from `classEnrichmentCache.ts:198-203` when the time-limit lookup fails). Both use `peekReplicatedRows`.
  - Classes, owed hide counts: `withUnsentEdits` (`:856-868`) runs at every sync's start (`:896`) and after an owed retry (`:888`). It uses `peekReplicatedRowsIncludingOtherAccounts`, and still returns null on a failed read.
  - Trials: the tombstone check (`ReplicatedTrialsTable.ts:332`) uses `peekReplicatedRows`. Classes have no tombstone check; round 1's text was wrong to name one.
  - Entries: `afterSuccessfulSync` (`ReplicatedEntriesTable.ts:586-598`) calls `get(id)` per guarded deletion. It uses one `peekReplicatedRows` over `_deletedIds`, raw, so a row still present keeps its guard.
- **Eviction is unchanged in effect.** The bump `batchSet` overwrites is the one A removes. Rows the write skips lose a bump; they are dirty (never evicted) or held back for another account.

**Which syncs pay today.** A cold first open does not: the lookup returns on a miss before its write. The 3,000-transaction case is a **warm** replica: the 24-hour self-heal, a partial replica, or a second account taking over a cached show.

**Ordinary reads (`get()`) are left alone.** Their access-stat write is the C3-fixed path, it has a test, and it is one write per user read, not per synced row.

**B. Scope reads by index, once per pass where safe (MYK9-2579).**

- **Entries, trials and classes declare `localScopeIndex: 'show' | 'trial'`.** Dogs, shows and paperwork prints keep the whole read: no index answers their filter.
- **The index is used only for a concrete scope value.** The engine reads by index only when the adapter declares one **and** `scope.value` is truthy. That is the same test the adapters use for "all rows" (`ReplicatedClassesTable.ts:904`, `:936`, `:944-945`; `ReplicatedTrialsTable.ts:285`, `:314`, `:343-344`). An unscoped pass is real: `replicatedClassesTable.sync('')` at `useClassEditActions.ts:64`, `:80` and `useBulkClassEntryFee.ts:45`. It keeps today's whole-table read. Entries always pass a show (`ReplicatedEntriesTable.ts:509`).
- **No new envelope reader.** Round 1 proposed one because A's map needed owners and dirty flags. A now reads by key, and the coverage maths reads only `id` and `_localOnly` (`replicaCoverage.ts:17-32`, `:82-84`). So:
  - `getLocalRowsForScope` calls the existing `getByShowOrThrow` / `getByTrialOrThrow`.
  - `getAllRowsForScope` calls one new sibling, `getByIndexOrThrowIncludingOtherAccounts`, built like `getAllOrThrowIncludingOtherAccounts` (`ReplicatedTable.ts:1397-1401`).
  - Both go through `presentResult`, so entries' `presentRows` (`ReplicatedEntriesTable.ts:239-241`, which drops `_deletedIds`) applies to both coverage views, exactly as today. No caller can skip it. The round-2 risk of a deleted entry's envelope masking a missing active one does not arise.
- **The adapter's predicate still applies after the indexed read.** `ReplicatedTrialsTable` filters on `showId` **and** `!deletedAt`. The show index also returns a retained tombstone, which the server count excludes. `filterLocalRows` therefore stays as a post-filter on indexed adapters.
- Which call sites reuse the line-132 read and which re-read:
  - **Line 191 reuses it.** `cleanServerVersions` only needs the scope's ids at fetch time.
  - **Line 325 re-reads (P1).** The emptiness proof must see rows another sync cached during the count and fetch. Otherwise a zero-row response over a scope another pass just filled skips `verifyScopeEmpty`, and `runStaleCleanup` can delete those rows (they were written before `fetchStartedAt`). This re-read goes through the index too.
  - **Lines 364 and 457 re-read**, because they run after the pass's own writes. They read through the index.
- **Three whole-table reads stay, named.** Each one protects something, so B leaves them alone:
  - `repairStuckPendingFlagsOnce` (`syncReplicatedTable.ts:88`; `repairStuckPendingFlags.ts:98-99`, `:160-174`) scans once per table instance, and again only after a failed repair.
  - `staleCleanupKeepIds` (`replicaCoverage.ts:44-66`) runs on a full sync with cleanup and keeps rows outside the scope.
  - `removeStaleEntries` re-reads the table inside its delete transaction (`ReplicatedTable.ts:1709-1729`).

  A scope-bounded delete that keeps the protection is a separate design, filed only if the measurement shows those scans matter.

**C. Reconnect (MYK9-2595): stale queries only, collapse flaps, upload on every reconnect.**

- `refetchOnReconnect: true` refetches only stale queries. MYK9-365 (a cold offline boot pauses queries instead of erroring them) uses `onlineManager`, not this flag. A test pins both behaviours.
- **The upload leaves the download's rules.** On **every** reconnect the provider calls `mutationManager.requestUpload()` at once. It is an upload only: it carries no visibility check, costs nothing on an empty queue, and the runner already coalesces overlapping requests (`MutationUploadRunner.ts:83-88`, `:90-106`). A score queued in a second outage uploads when signal returns, whether or not the tab is visible.
- **The download pass collapses.** The first reconnect still starts its pass at once, as today. A reconnect within `UNTARGETED_PASS_MIN_GAP_MS` (15 s) of the last reconnect pass dispatches `replication:sync-requested` with `deferred: true`, the path realtime re-subscribes already use (`useSyncPassScheduler.ts:82-84`, `requestDeferred`). The provider keeps one ref, the last reconnect pass's start time.
- **The hidden-tab drop now costs only a download.** The scheduler's `fire()` drops a due pass while the tab is hidden (`syncPassScheduler.ts:59-60`; `canRun` at `useSyncPassScheduler.ts:38`). The round-2 premise is confirmed. With the upload moved out, the dropped pass is a download, and the visibility catch-up (`useSyncPassScheduler.ts:72-74`) runs it when the tab returns. A phone whose page is frozen runs no timer at all. Its catch-up pass, which also uploads, runs on unlock.
- This differs from the issue's suggestion ("send the reconnect pass through the scheduler's minimum gap"). Applied to every reconnect, that would hold a judge's queued scores back by up to 15 s.
- The RBAC refresh on `online` stays. It is one request, and MYK9-200 depends on it.

## The do-nothing, delete or link options, weighed

- **Do nothing.** No device was profiled. Venues are not flooded with requests today, and Phase 3 of `docs/plan-show-day-db-load.md` already shipped the cadence work. The risk A targets is a score save waiting behind about 3,000 serial transactions during a warm full sync of a 1,500-entry show. **The owner chose to build all three (2026-11-29).**
- **Delete.** Removing eviction would drop the access-stat writes entirely. The issue marks that out of scope, and quota pressure on phones is real (MYK9-1356).
- **B** is low-risk. Classes sync once per trial, so a 10-trial show reads the whole classes table 20 or more times per pass.
- **C** is a one-line flag change, one upload call and one ref.

**The latency figure needs a physical phone.** A mobile profile on the Windows PC commits IndexedDB transactions to PC storage, so it can only show a stall smaller than a phone's. The figure is therefore:

- taken on a representative physical Android phone (a low-end model of the kind judges bring), through Chrome remote debugging from the Mac;
- the commit time of a `set(..., isDirty)` during a warm full sync of a 1,500-row replica, before and after A, read from `measurePerf` marks (`perf.ts`);
- recorded on MYK9-2578, or recorded there as **unmeasured** if no such phone is available.

Since the owner chose to build A, the figure is evidence of the gain. It no longer gates the ship. The Windows PC walk stays the functional check.

## Order and size

Three PRs, one per section. A no longer builds on B, so their order is free:

1. B: scope by index. Shipped (#4611).
2. A: the primitive and its callers. Waiting on the phone measurement.
3. C: the reconnect. Dropped (#4610 closed).

None needs a migration.

## Testing

Read counting uses fake-indexeddb with `IDBIndex.prototype.getAll`, `IDBObjectStore.prototype.get` and `db.transaction` wrapped to record the index name and the transaction mode.

- **A:**
  - A warm sync of N rows opens a count of transactions that does not grow with N. Same-account sync and a second-account takeover are both measured.
  - **No sync-time access write.** A spy on `getReplicatedRowIncludingOtherAccounts` (the one access-stat writer; `get()` and `getReplicatedRow()` reach it) sees zero calls while a sync runs in each scenario: the happy path; a takeover; a class sync whose hide-count lookup fails (`savedHideCounts`); one whose time-limit lookup fails (`cachedTimeLimitRules`); a sync with owed hide counts, at its start and after its retry (`withUnsentEdits`); a trial tombstone; an entries full sync with a guarded deletion and completed cleanup (`afterSuccessfulSync`).
  - A guarded entry still present on the device keeps its guard, and one gone loses it, as today.
  - A row that moved scope (a class whose trial changed) is found by key and reconciled.
  - A row made dirty between the map read and its branch takes the dirty path. A dirty row acknowledged in that gap is not re-marked.
  - The C3 race test passes unchanged, and the foreign-unsent-row test still holds the row back.
  - `verify:offline` (score a dog offline during a full sync, reload, reconnect) runs on the Windows PC. The phone figure is recorded as above.
- **B:** each scenario asserts the `tableName`-index reads it expects, counted separately from scope reads.
  - **Steady state:** a second incremental sync on the same table instance (repair already done) of entries, classes and trials makes **zero** `tableName`-index reads. Its scope reads hit `tableName_showId` or `tableName_trialId`.
  - **First sync of a table instance:** exactly one `tableName` read, the repair's. A failed repair repeats it on the next sync.
  - **Full sync with cleanup:** exactly two more. One readonly (`staleCleanupKeepIds`) and one inside a readwrite transaction (`removeStaleEntries`).
  - **Unscoped pass:** `replicatedClassesTable.sync('')` on a warm replica of two trials reads the whole table, covers both trials, and treats neither as short.
  - **Coverage views match today's.** For each indexed adapter, the indexed views and the old whole-table views return the same rows. The cases: a guarded entry (in `_deletedIds`, still cached), a retained trial tombstone, another account's row.
  - The MYK9-774 failed-read test still throws, through the index path.
  - Other accounts' rows are still included in the emptiness proof.
  - A cache fill between the initial read and an empty server response is not deleted (P1).
  - The time of a scoped classes pass is recorded before and after, with 2,000 classes on the device.
- **C:**
  - One reconnect: no refetch of a fresh query, one immediate pass, one upload request.
  - A burst: one immediate pass and exactly one trailing pass. A score queued offline after the first pass uploads at the next reconnect, before the trailing pass.
  - **Hidden tab:** a burst, then the tab hidden before the trailing timer fires. The queued score is uploaded anyway, and the dropped pass runs when the tab becomes visible.
  - The MYK9-365 test passes.
  - Request counts are recorded on the next load rehearsal (MYK9-126).

## Round 3 (2026-11-29)

The owner chose to build the full plan and accept a third design round. Round 2's six risks are designed here:

1. Entries' `presentRows`: B, "No new envelope reader". The coverage views keep `presentResult`; the envelope reader that caused the risk is gone.
2. A pass with no scope value: B, "only for a concrete scope value".
3. Adapter bookkeeping reads: the primitive and A, "Adapter bookkeeping"; tested under A.
4. Repair and cleanup scans: B, "Three whole-table reads stay"; tested per scenario under B.
5. The hidden-tab trailing pass: C, "The upload leaves the download's rules". The premise is confirmed.
6. The latency gate: "The latency figure needs a physical phone". It is recorded, or recorded as unmeasured, and no longer gates A.

Risk 1 sat in round 1's envelope reader, which this round removes along with the scope map that needed it. The new shape adds one read primitive, one index sibling and one ref. The new branch it creates is the dirty-row re-read in A. That branch has its own test. Nothing is left undesigned. The phone figure stays unmeasured until a phone is used.
