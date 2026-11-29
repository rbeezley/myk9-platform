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

- Before the loop, read the scope's rows, including other accounts' rows, in one readonly transaction (B gives the scope read), and build `Map<id, ReplicatedRow>`.
- The loop looks `existing` up in the map. Ids the scope read did not cover (an adapter whose scope cannot be indexed) fall back to one batched readonly `get` per page of ids.
- A sync is not a user reading a row, so it bumps no access stats.

This read is earlier than today's per-row read. It does not create a new race, it widens a window that already exists:

- Today the per-row read also happens before `batchSet`.
- `batchSet` re-reads each row inside its own readwrite transaction and skips a row that is dirty (`ReplicatedTableBatch.ts:88-96`) or that holds a newer server version (`shouldKeepNewerRowInTx`).
- A score saved after the pre-read is therefore still protected at the write.
- The dirty-row branch (`reconcileDirtyRemoteRow`, `mergeDirtyRow`) keeps its own transactions, unchanged.

**Ordinary reads (`get()`) are left alone in this change.** Their access-stat write is the C3-fixed path, it has a test, and it is one write per user read, not per synced row. Batching or sampling those writes would change eviction behaviour, so it is a separate question, and this plan does not raise it.

**B. Scope reads by index, once per pass (MYK9-2579).**

- An adapter may declare `localScopeIndex: 'show' | 'trial'`. When it does, `getLocalRowsForScope` and `getAllRowsForScope` read through `getBy*WithStatus`, with the same throw-on-failed-read contract as today (MYK9-774).
- `filterLocalRows` stays only for adapters whose scope no index answers.
- The pass reads the scope once at line 132, with other accounts' rows included, and derives the own-account view in memory.
- Lines 191 and 325 reuse that read.
- Lines 364 and 457 **must re-read**, because they run after the pass's own writes. They read through the index.

**C. Reconnect (MYK9-2595): stale queries only, and collapse flaps, without delaying the score upload.**

- `refetchOnReconnect: true` refetches only stale queries. Check MYK9-365 (a cold offline boot pauses queries instead of erroring them): it uses `onlineManager`, not this flag. A test pins both behaviours.
- The reconnect sync pass stays **immediate on the first reconnect**, because it carries the score upload. Repeat reconnects within `UNTARGETED_PASS_MIN_GAP_MS` (15 s) of the last pass collapse into one deferred pass, via the scheduler's existing `requestDeferred`.
- This differs from the issue's suggestion ("send the reconnect pass through the scheduler's minimum gap"). Applied to every reconnect, that would hold a judge's queued scores back by up to 15 s after signal returns.
- The RBAC refresh on `online` stays. It is one request, and MYK9-200 depends on it.

## The do-nothing, delete or link options, weighed

- **Do nothing.** No device was profiled. Venues are not flooded with requests today, and Phase 3 of `docs/plan-show-day-db-load.md` already shipped the cadence work. The risk this plan targets is a score save waiting behind about 3,000 serial transactions during a full sync of a 1,500-entry show. Today that happens on first open, on the 24-hour self-heal and on a partial replica. It is plausible on a low-end phone at a show and cheap to measure. **Recommendation:** measure first. Build the benchmark in A's first criterion (transaction count plus commit latency of a `set(..., isDirty)` during a 1,500-row sync, in fake-indexeddb or in a browser). Ship A only if the latency is visible, more than about 250 ms.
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

- **A:** a test counts the IndexedDB transactions a sync of N rows opens (fake-indexeddb with a spy on `db.transaction`) and pins that the count does not grow by 2 per row. The C3 race test passes unchanged. The foreign-unsent-row test still holds the row back. Run `verify:offline` (score a dog offline during a full sync, reload, reconnect) on the Windows PC.
- **B:** a test with a spy on `getAllOrThrow(undefined)` asserts that no unscoped read happens for entries, classes or trials. The MYK9-774 failed-read test still throws. A test pins that other accounts' rows are still included in the emptiness proof. Record the time of a scoped classes pass before and after, with 2,000 classes on the device.
- **C:** a test that goes offline and back online asserts no refetch of a fresh query and one sync pass per flap burst, with the first pass immediate. The MYK9-365 test passes. Request counts are recorded on the next load rehearsal (MYK9-126).
