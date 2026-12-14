# Show-day database load: cut per-device reads, then find the Micro ceiling

> **Status:** Active

Linear: MYK9-126 (G9 capacity), MYK9-109 (load gate). Evidence: G9 rehearsal [run 39390552156](https://github.com/rbeezley/myk9-platform/actions/runs/39390552156), 2026-10-20; rehearsals at `sessions=50` on 2026-10-20 (baseline), 2026-10-22 (Phase 3) and 2026-10-23 (first paint), compared on MYK9-126.

## What happened on 2026-10-20

358 connected devices (20 ringside) on Supabase Micro.

- **08:30 UTC:** about 3,760 requests a minute arrived.
- **From 08:30:** PostgREST could not get a pooled connection (`PGRST003`), and queries hit the statement timeout (`57014`).
- **08:35–08:37:** Supavisor checkouts waited 15 s (`ECHECKOUTTIMEOUT`).
- **08:38:05:** Postgres restarted (`pg_postmaster_start_time()`). It probably ran out of memory on the 1 GB machine; the logs don't record the cause.
- **Result:** 25.6% of requests failed, 74.4% availability, 0 of 20 ringside workflows completed.

The "81% CPU" figure is a lower bound, because the sampler reached the database for only 14% of its CPU readings.

## Where the load comes from

### Per-query cost

Measured idle on 2026-10-20, as real users, inside `BEGIN READ ONLY` with RLS applied:

| Read                                                                | Caller                 | Plan     | Execute    | Note                                                                                                         |
| ------------------------------------------------------------------- | ---------------------- | -------- | ---------- | ------------------------------------------------------------------------------------------------------------ |
| `view_authenticated_entry_results` (and `_replication`), full delta | exhibitor or secretary | 30–40 ms | 250–260 ms | 41 subplans; a per-entry aggregate runs 518 times                                                            |
| Same view, **no changed rows** (a steady-state poll)                | exhibitor or secretary | 20 ms    | 32 ms      | `updated_at` is `GREATEST(...)` over 8 joined tables, so no index helps and the whole view is computed first |
| `get_account_today_entries()`                                       | exhibitor              | <1 ms    | 23 ms      | runs once per signed-in device                                                                               |
| `dogs` delta, staff, unscoped                                       | secretary              | 1 ms     | 5 ms       | cheap alone; slow only under contention                                                                      |
| `classes` delta                                                     | either                 | 1 ms     | 5 ms       | cheap alone                                                                                                  |
| `get_user_permissions`                                              | secretary              | <1 ms    | 2.5 ms     | cheap alone                                                                                                  |

The statement statistics since the 08:38 restart rank by total time:

1. Realtime WAL polling: 37,560 calls, 393 s, 66 million blocks.
2. The `dogs` delta: 376 s.
3. The entry-results view: 219 s, 1.8 s mean.
4. `judge_assignments`: 164 s.
5. `classes`: 115 s.
6. `get_user_permissions`: 107 s.

### Per-device cadence

From the code map (file:line evidence is in the MYK9-126 thread).

**The 60 s sync pass.** Every device runs it, and it is unscoped (`App.tsx:221` gives no `syncScopeId`). It covers 12 tables, each with a row-count query plus a delta read. Every pass also runs non-delta id scans of `dogs`, `dog_registrations` and `clubs`, and (before MYK9-1300) re-downloaded all unavailable armbands.

**Realtime nudges.** Each `show:{id}:changes` broadcast starts a **full** pass on every subscribed device after only a 400 ms debounce, bypassing the 15 s minimum gap. One score therefore makes every device in the show re-sync all 12 tables at almost the same moment.

**Independent pollers:**

- notification monitor: 30 s, re-reads every class and entry of the show with no delta, and runs even with nothing watched;
- `get_account_today_entries`: re-invalidated on every replica write;
- RBAC: 3 RPCs every 5 min, cache cleared first;
- `usePersonIdentity`: 60 s;
- notifications, favorites and queue places: 30–60 s;
- ringside heartbeat: 30 s.

### The harness models most of this badly

248 of the 358 sessions are virtual readers that make 3 requests a minute (`classes`, the entries view, `dogs`). They make no count queries, RPCs, id scans or pollers. They also poll the entries view, which the real 60 s pass skips, and they let ticks overlap.

So the 2026-10-20 number is neither the real app's ceiling nor a safe overestimate. **Phase 1 fixes the harness first**, otherwise no later number can be trusted.

## Validation Profile

- Risk: high
- Validation: full
- Rationale: Phases 3 and 4 touch the offline replication scheduler, ringside sync paths and a visibility-enforcing view, and every rehearsal is a write to the shared Supabase project.

## How the rehearsals run [ADDED]

Every rehearsal reseeds and loads the shared project (`sojmvhhwsjxmfistvzbe`), so it is a shared-system write and never runs unattended or inside an orchestrated run:

- The owner asks for each run in chat and approves the `load-rehearsal` environment gate on GitHub; the agent cannot approve it.
- Run in a window where nobody is walking staging; it is slow for the whole load and for about 10 minutes after.
- Before dispatch: CI idle (the 16-runner headroom check), `pg_stat_activity` quiet, and no `PGRST003` or `57014` lines in the last 15 minutes of logs. A run that follows another by less than 30 minutes measures the previous run's tail.
- A run that restarts Postgres (`pg_postmaster_start_time()` moved) is a FAIL with no numbers, and the next run waits until the owner confirms the project is healthy in the dashboard.
- If cleanup fails to restore the fixture, the next run's reseed resets it; the operator reseed in `seed-reset` is the manual path. The cleanup's own failure reporting is #3139.
- Kill switch: cancelling the workflow run stops the shards; the `cleanup` job still runs (`if: always()`), so a cancelled run leaves no load behind.

## Phases

Each phase ships as its own PR and its own test run. A phase is complete only when its tests pass and its measurement is recorded on MYK9-126.

**Pass criteria for a run** are the README targets G9 already evaluates: p95 API < 200 ms, page loads < 3 s, error rate < 5%, > 100 req/s, plus no Postgres restart, platform-sampler resource coverage ≥ 80% and connection coverage ≥ 80% (a run below either coverage figure is "no verdict", because its CPU and connection numbers are floors, as on 2026-10-20), and generator evidence HEALTHY on every runner. [ADDED]

**Reverting a phase.** Phase 3 lands behind per-change flags in `config/features.ts` (one flag each for scoped nudges, the slower subscribed cadence, the count cadence and the dog-id cadence), defaulting ON, so a rehearsal can A/B a single change and a regression can be turned off by a flag flip plus Deploy myK9Show rather than a revert PR. Phase 4's migration carries a written rollback (the previous view and function definitions, copied from the latest migration that defines them). [ADDED]

**What reaches production.** The rehearsal builds `main` on the runners, so it measures merged code before it is deployed. Production changes only on Deploy myK9Show, which the owner runs; a migration reaches the database only on `supabase db push`, which the owner requests. Each phase's PR says which of the two it needs. [ADDED]

### Phase 1: make the harness measure the real app

**Done 2026-10-20** (MYK9-1271; #3142, #3146). Two deviations from the list below: Supavisor checkouts and `PGRST003` are counted per status and code from the API responses, not scraped from the logs; and the sampler keeps its existing 10 s statement timeout. The smoke run is [39487970380](https://github.com/rbeezley/myk9-platform/actions/runs/39487970380), which is also the Phase 2 baseline.

- [x] Virtual readers replay the app's actual sync pass by importing the replication adapters' query builders, not hand-written URLs. Same tables, count queries, scope, in-flight guard and cadence. Replace the fidelity test's hand-written URL with an import of the adapter.
- [x] Add a `sessions` input to the `Manual G9 Load Rehearsal` workflow (for example 50 / 100 / 200 / 358), keeping the role mix proportional.
- [x] Record per run: `pg_postmaster_start_time()` before and after (a restart fails the run), Supavisor checkout errors, and `PGRST003` counts from the logs.
- [x] Tests: unit tests on the adapter-backed virtual reader and the session-count split; one smoke run at `sessions=50`. The smoke run is a shared-system write under the rules above, so it needs the owner's request and gate approval like any rehearsal. [EXPANDED]
- [x] Keep the virtual reader's in-flight guard: a tick that starts while the previous sync is still running is skipped and counted, so a slow database cannot make the harness send more than the app would. The README's 140 s syncs against a 60 s cadence came from the missing guard. [ADDED]
- [x] Make the platform sampler survive an outage: sample over the admin pooler on port 6543 with a 5 s statement timeout and a retry, and report coverage as a first-class number so a low-coverage run reads "no verdict" rather than "81% CPU". [ADDED]

### Phase 2: baseline the ceiling on today's code

**Done 2026-10-20: the baseline is a FAIL at 50 sessions** (42 exhibitors, 8 secretary-side, 3 ringside), from [run 39487970380](https://github.com/rbeezley/myk9-platform/actions/runs/39487970380) on `90030fbf7`. Full numbers are on MYK9-126.

- The step-down below did not run as written. 100 and 200 would only fail harder, 25 is not a workflow size, and the owner chose to take the 50 run as the "before" number rather than step lower.
- Headline numbers:
  - about 31 requests per device per minute;
  - CPU 99.8% and IO 100%, with resource coverage 71.4%, so those readings are floors;
  - API p95 61.4 s and availability 98.86%;
  - 29 of 50 sessions failed, including every ringside scorer;
  - no Postgres restart.
- Where the database time went, from the top 20 `pg_stat_statements` deltas:
  - the 60 s sync pass's own reads: 52%;
  - `dogs` with owner and registration embeds: 18%;
  - realtime: 14%;
  - RPCs: 12%.
- The largest single sync statement is the `armbands` re-download (about 0.7 s per call). The per-table counts total about 135 s.
- **The entry-results view is not in the top 20**, so Phase 3 comes before Phase 4. Within Phase 3, items 8 (armbands), 3 (counts) and 4 (dog ids) move up.
- The comparison for every later change: requests per device per minute and the statement shares above, at `sessions=50`.

The original step-down rule, kept for Phase 5:

- [ ] Step-down runs at 100, then 200, on unchanged app code. Stop at the first failing size. This gives the "before" number for every later change.
- [ ] If 100 fails, step down to 50, then 25. The first passing size is the baseline; "below 25" means the problem is not load and the run is investigated as an incident first. [ADDED]
- [ ] Each size is one run. A second run at the same size happens only when the first is "no verdict" (sampler coverage or generator evidence), never to get a better number. [ADDED]

### Phase 3: client changes, the largest and cheapest wins

No schema change. Ordered by expected load removed per device.

1. [x] **Nudges sync only what changed.** (MYK9-1304) A `show:{id}:changes` change broadcast now dispatches a scoped request instead of a bare full pass: `entries` syncs `entries:{showId}`, `paperwork_prints` syncs `paperwork_prints:{showId}`, and `classes` syncs one `classes:{trialId}` per trial of the show from the replica (no trials in the replica falls back to the bare full pass, since a scoped pass with no target would sync nothing). `showNudgeGate.ts` spaces them at least 5 s apart per show on the monotonic clock, coalescing a burst into one trailing pass with the union of tables, and adds a 0 to 3 s jitter drawn once per device; a nudge during an in-flight pass is queued by the provider and runs once after it. Behind `features.replicationScopedNudges` (default ON); the reconnect (deferred) nudge is unchanged. Trade-offs: a scoped pass refreshes only the named tables, so armbands, dogs and trials changes ride the poll (the MYK9-1305 trade); a `reconcile:` envelope or a classes signal naming a class the device does not have falls back to the full pass; a score fires `entries` first and `classes` a few ms later from `refresh_class_scoring_state`, so a device whose jitter is near zero may take one more gap (5 s plus jitter) to show the class progress counts; and the first scoped `entries:{showId}` pass on a device that never synced that show scope downloads the show's entries once (same as the upload-triggered scoped path).
2. [x] **A slower poll while realtime is up.** (MYK9-1305) While any show channel is `SUBSCRIBED` and the device is online, the untargeted pass runs every 3 to 5 minutes (uniform jitter, device clock); offline or unsubscribed it stays at 60 s, and a drop re-times the pending tick from the last tick so the device is back on 60 s within one tick. Behind `features.replicationSubscribedCadence` (default ON). The rejoin pass is the existing deferred nudge (within the 15 s scheduler gap, MYK9-1054), deliberately not run at 0 s; the 24 h full sync, the 60 s `since` buffer and a throwing sync's cadence are unchanged. The channel broadcasts only entries, classes and paperwork_prints (`showChangeSignal.ts`), so while subscribed, changes to armbands, dogs, dog_registrations, people, waitlist, trials and shows reach a device within 3 to 5 min instead of 60 s unless an entries or classes nudge runs a full pass first; this is the accepted trade. With the count every ~10 min (MYK9-1301) and passes 3 to 5 min apart, a server-side hard delete is repaired within about 15 min worst case. The rehearsal's virtual readers poll at 60 s by default; `LOAD_TEST_SUBSCRIBED_CADENCE=true` switches them to the 3 to 5 min cadence for the A/B. (MYK9-3027) The rehearsal now runs a mix: `LOAD_TEST_SUBSCRIBED_PERCENT` (workflow input `subscribed_percent`, default 80) puts that share of readers on the 3 to 5 min cadence and the rest at 60 s; 0 is the all-60 s worst case. The 80 is a judgment (most show-day phones are in hand with a live connection), to be replaced by the measured share of SUBSCRIBED devices. The mix is named in the evidence and step summary, and shards that disagree cannot be aggregated.
3. [x] **Run the per-table count query less often, not never.** (MYK9-1301, #3175) [EXPANDED] The count is not decoration: `syncReplicatedTable.ts:154-185` compares it with the local rows to detect a partial replica (MYK9-752) and a server-side hard delete (MYK9-775), and triggers the full sync that repairs both. Removing it regresses deletion detection by up to 24 h. Instead run it on every Nth pass (for example every 10 minutes, and always on the first pass after a reconnect), and always when a delta returns a full page. Pin in a test that a hard delete on the server is still reflected on the device within the new interval, and that a pending local create still never counts (MYK9-752).
4. [x] **Dog, registration and club id scans: first pass after a reload, after an engine full sync, at most hourly; flag `replicationDogIdCadence`.** (MYK9-1302) The unscoped id reads of `dogs` (`reconcileDeleted`), `dog_registrations` (`reconcileWithServerIds`) and `clubs` (`reconcileVisibility`, its count plus id read) no longer run after every pass: `services/replication/idScanCadence.ts` runs them when the device has no completed scan for the table (first pass after a reload, and after an account change, since the replicas are not cleared on sign-out), when the engine pass was a `full-sync`, when the last completed scan is 60 minutes old, or when the clock moved backwards. A scan that failed, returned incomplete, or (registrations) kept rows for the next pass leaves the debt; a stamp from a scan that began before an account change is dropped. `dog_registrations` also gains an engine row count with the new adapter option `detectOverReplica`: a count below the device's server-backed rows forces the full sync, the engine prunes nothing itself, and the id pass then prunes with its fence, queue and placeholder guards, so a removal reaches the device within the count cadence (about 10 min, item 3) while the count runs and within 60 min otherwise. `dogs` deliberately has no count yet: its fetch is one request capped at PostgREST's 1000 rows, so a count above that would read as a partial replica on every pass (MYK9-1321 pages the fetch and adds the count together); its bound is 60 min. A user with zero local rows forces `full-sync` every pass and so still scans every pass, unless the scope is known empty: the last full sync recorded `expectedRemoteRows` 0 for it (MYK9-3037, `emptyScopeIsKnownEmpty`), in which case the count follows its ~10 min cadence. Staff scans stay unscoped. `features.replicationDogIdCadence = false` restores the every-pass scans. The rehearsal's virtual readers follow the same cadence; `LOAD_TEST_ID_SCAN_EVERY_PASS=true` restores every-pass scans for the A/B.
5. [x] **Notification monitor** (MYK9-1306, #3173)**:** enable it only with a non-empty watch set, drop `refetchInterval` while realtime is subscribed, and build its snapshot from the replica where possible.
6. [x] **`get_account_today_entries`** (MYK9-1307, #3174)**:** a longer `staleTime`, and invalidation coalesced to at most every 30 s.
7. [x] **RBAC and identity** (MYK9-1308, #3176)**:** stop clearing the cache before the 5 min refresh, refresh on focus instead of a timer, and drop identity's `refetchInterval`. Bound (implemented, MYK9-1308): a role change or suspension takes effect on the next focus or tab-visible (at most once per 60 s), next reconnect, next `TOKEN_REFRESHED`/`USER_UPDATED`, or at most 15 minutes on a screen that stays visible (one slow safety-net timer that also invalidates identity); a refresh replaces the RBAC cache on success and leaves it intact on failure.
8. [x] **An `updated_at` delta for armbands**, instead of re-downloading on every sync. (MYK9-1300, #3182 and #3187) `armbands.updated_at` (`NOT NULL DEFAULT now()`, bumped by a `BEFORE UPDATE` trigger; a schema change inside Phase 3) lets `ReplicatedArmbandsTable` read only rows changed since the server watermark, released ones included: a release removes the clean local copy and is never cached. A full sync (an empty replica, an account change, a count mismatch, 24 h) still reads assigned rows only, keyset-paged past `max_rows`. Armbands now sync in one mode, all shows at once: the at-show per-show call was dropped, because per-show passes lifted the table-level watermark the all-shows pass reads. Measured as a real user, migration applied in a rolled-back transaction: the read went from 273 ms / 53 rows (secretary) and 26 ms / 46 rows (exhibitor) to 2.1 ms and 0.1 ms with 0 rows on a steady-state pass. Trade-offs: a hard delete, an RLS change or a mid-session grant reaches a device on the count cadence (about 10 min) rather than the next pass; syncs run independently, so a full sync finishing after a delta can re-cache a just-released armband until the next counted pass; an account holding no armband still takes the full read every pass. The rehearsal's virtual readers mirror the new reads.
9. [ ] **Dogs reads: embeds replaced by batched lookups, 5 min `staleTime` on the roster queries; server-first kept per MYK9-1139.** (MYK9-1303) The 18% `dogs` statements were `getAllDogs` / `getDogsByOwner` / `searchDogs` in `services/database/dogs/reads.ts`, which asked PostgREST for `owner:people(...)` and `registrations:dog_registrations(*)` embeds. They now read plain `dogs` rows and attach owners and registrations from the batched `.in()` lookups the device path uses. The replica is deliberately not the first read (MYK9-1139: a warm replica can hold the previous account's dogs), so the saving is statement cost and call volume. Callers: `useDogsByOwnerQuery` at `useNotificationMonitor.ts:115` (every signed-in exhibitor, app-wide), `useMilestones.ts:93`, `useDogStoreCompat.ts:414`, `MyEntriesPage/index.tsx:179` (exhibitors); `useDogsQuery` at `useDogStoreCompat.ts:54`, `useCommandPaletteData.tsx:22`, `useExhibitorResults.ts:160`, `useMyLifetimeStats.ts:154`, `useDogManagement` (exhibitors with `own` scope, secretaries and admins with `showAll`); `useDogsSearchQuery` has no caller. All of one key share a fetch. The roster invalidations from a registrations-replica change are coalesced (the first change refreshes at once, then at most one trailing refresh per 15 s window), while a registration add, edit or delete on this device, a dog write and a Discard refresh the rosters immediately.

Offline-first guard: every change keeps the replica correct with realtime down. The fallback cadence is only slower, never removed. Read `docs/INTENT.md` for ringside before touching the at-show paths.

Edge cases each change must handle: [ADDED]

- **Channel state flaps.** A device whose realtime channel drops and rejoins must fall back to the 60 s cadence within one tick of the drop, and must run one immediate pass on rejoin (it may have missed nudges). Test with a mocked channel status sequence `SUBSCRIBED → CLOSED → SUBSCRIBED`.
- **A device with several shows.** A secretary with two shows open gets nudges from both; the minimum gap is per show, the jitter is per device.
- **Tab hidden, then shown.** `syncPassScheduler.ts` already skips hidden tabs; a tab shown after a long hide runs one pass immediately, not a burst for every skipped tick.
- **The 60 s replication buffer** (`parseUpdatedAt.ts:34` holds `since` back by 60 s) still applies with a slower cadence, so a longer interval never widens a gap in the delta.
- **Clock skew.** Jitter and gaps are measured on the device's monotonic clock, never compared with server timestamps.
- **The 24 h forced full sync** keeps its current schedule under every cadence change.

Failure modes: a sync that throws keeps the old cadence (no backoff doubling, which the package has constants for but never used); a nudge that arrives during an in-flight pass marks the pass dirty and runs one more pass after it, not a parallel one. [ADDED]

Tests:

- unit tests for scheduler gap and jitter, subscribed-versus-fallback cadence, the count cadence rule, and the edge cases above;
- the replication suites green, run shuffled six times or more, since the scheduler carries module-scope state;
- one e2e at-show journey, and the existing offline e2e (airplane mode) to show the fallback still syncs;
- then a Phase 2-sized rehearsal comparing requests per device per minute against the baseline, with each change's flag toggled in turn if the aggregate did not move as expected.

**Measured 2026-10-22, no verdict yet.** [Run 39805714958](https://github.com/rbeezley/myk9-platform/actions/runs/39805714958) on `651b89758` at `sessions=50`: shards 14 and 15 failed the fixture preflight (518 entries, see MYK9-1331 below), so 44 sessions loaded and the aggregate refused. Shard figures aggregated by hand from the 14 shard artifacts; DB figures from the platform sampler, which covered 92.9% of the window. Full tables on MYK9-126, per-change numbers on MYK9-1301 to 1308.

- Backend: API p95 61.4 s → 18.8 s, availability 98.86% → 99.68%, error rate 0.0114 → 0.0032, no 504s (baseline 54), top-20 statement time 1076 s → 747 s (21.5 → 17.0 s per session, −21%). CPU 99.9% and IO 100%: Micro is still saturated at this size. No Postgres restart in either run.
- Requests per device per minute went 30.8 → 49.1. Confounded: the baseline's stalled sessions made fewer requests; healthier sessions progress through more pages. DB time per session is the cleaner comparison.
- Statement shares: counts 135 s → 47 s (item 3); armbands 118 s of 702 ms re-downloads → 42 s, mostly 87 ms deltas (item 8); `dog_registrations` id scan 42 s → below the top 20 (item 4); realtime 147 s → 62 s; RPCs 149 s → 76 s. The `dogs` embeds (190 s) are gone, but their replacement, plain `dogs` reads plus the batched `dog_registrations` lookup, costs 242 s over 2247 calls because rosters refetch about every sync pass (MYK9-1332; item 9's 5 min `staleTime` never applies).
- Sessions: 24 of 44 failed (baseline 29 of 50), every ringside scorer among them, on `dog-card` and `submit-btn` readiness waits (MYK9-1333, carried out of MYK9-126).
- Why no verdict: `seed-demo.sql` seeds a waitlist row that the `waitlist-offer-expiration` cron promotes on the first quarter-hour tick after any reseed, so the demo show holds 518 entries from then on and any shard whose preflight runs late refuses (MYK9-1331; the 2026-10-20 smoke saw the same 518). Re-run after that fix, before any A/B arm.

**Measured 2026-10-23, FAIL.** [Run 39992612026](https://github.com/rbeezley/myk9-platform/actions/runs/39992612026) on `d96e693b3` (after #3222 MYK9-1333 and #3223 MYK9-1345 to 1351) at `sessions=50`: all 16 shards loaded and the sampler covered 100% of the window, so this is the first run since the baseline with a verdict. Full table and chart page on MYK9-126; the three runs' artifacts are under `relay-artifacts/` on branch `claude/orchestrate-myk9-1345-1351-s8ofq9`.

- Backend went the wrong way against the 2026-10-22 run: API p95 18.8 s → 24.2 s over completed responses (19.5 s → 30.0 s when the client-deadline aborts are counted at 30 s), availability 99.68% → 96.15%, error rate 0.0032 → 0.0385, no 504s, `57014` 15 → 20, top-20 statement time 747 s → 1393 s (17.0 → 27.9 s per session). CPU 99.8%, IO 100%, 35 of 60 connections, no Postgres restart.
- Most of the availability drop is the MYK9-1351 read deadline measuring what used to hide in long waits: 961 requests ended with no response (44 before), and the harness counts an aborted read as a failed request outside the duration samples. The statement time is the real signal: calls rose about 10% while the per-session reads got two to three times slower each (`-3399507815843643207` 165 → 401 ms mean, `-4321479235382101536` 146 → 279 ms, `-3985746924370079985` 87 → 301 ms; the largest line, `-7607542805221317943`, 143 s → 285 s over 2017 calls). Firing the first-paint reads in parallel on a saturated CPU raises contention without adding work, and a read abandoned at 30 s may keep its statement running while the client retries. The ids still need resolving against live `pg_stat_statements`.
- Pages did not move: 25 of 50 sessions failed on the same waits as before (`run-order-read` 16, `exhibitor-check-in` 5, every ringside scorer on `submit-btn`, Show Desk 1), so MYK9-1333's re-measure criterion is not met. Page p95 453 → 423 ms.
- New: the two ringside shards ended with 9 and 8 writes still queued (queue max 11, final 17; both earlier runs drained to 0), scoring p95 7.8 → 13.9 s, and the persisted-score check could not read its results (MYK9-1374).
- Consequence for the plan: the client-side items are no longer moving the 50-session Micro result, so Phase 4's changed-since check and the Phase 5 compute decision come next, after one answer the next run needs first: whether PostgREST cancels a statement whose client aborted, and whether the harness should count a `TimeoutError` abort apart from a transport failure.

### Phase 4: database, for whatever still costs too much

1. [ ] **A changed-since check for the entry-results view.** Each empty poll currently computes the whole view. Give the client a cheap "has anything in this show changed since T" question to ask before it queries the view. [EXPANDED] Two designs, in order of preference:
   - **Preferred: a `SECURITY DEFINER` function `entry_results_changed_since(show_id, since)`** that returns a boolean from `max(updated_at)` on each of the view's feed tables, scoped by show, through indexes on `(show_id, updated_at)` where they are missing. Eight index lookups, no new table, no trigger, nothing on the write path. It must restate the caller's show access (memory: Definer RPC Drops RLS), be `REVOKE`d from `anon` and `PUBLIC`, and be called only by the authenticated replication path.
   - **Fallback only if the function is not cheap enough: a per-show watermark row.** Not a statement-level trigger that `UPDATE`s one row per show on every write: 55 ringside scorers writing `entries` for the same show would serialise on that row, which is the OCC conflict storm (memory: Ringside OCC Conflict Storm) moved into the database. If this design is needed, the bump must never be a row lock in the scoring transaction (for example `pg_notify` consumed by a cron, or an `INSERT`-only log with a periodic collapse).
   - **Leak budget, stated:** either design tells an authenticated caller "something in this show changed after T". It must not tell them _what_: no row ids, no counts, no distinction between a released and an unreleased score. Results visibility still comes only from the view. This is **security-sensitive**: the view enforces release and visibility, so the change needs the `independent` review floor (Codex) and behavioral SQL tests showing results stay hidden until release (memory: Public Results Release Gate) and that the new function returns the same answer for an exhibitor who can and cannot see a given entry.
2. [ ] **Cut the view's own cost:** collapse the 518 per-entry runs of the profile-tie aggregate into one grouped join, and measure planning time (20–40 ms per call, re-planned on every request under transaction pooling). Copy from the LATEST migration that defines the view (`20261014214300_myk9_1162_held_entries.sql` as of 2026-10-20), carry the inline `WITH (security_invoker = …)` clause, replace the star with the explicit column list the live view returns, and `CREATE OR REPLACE` rather than `DROP` so the ACL survives (memory: `replace-view-reloptions`, `select-star-reexpands`). [EXPANDED]
3. [ ] **Realtime WAL cost:** the top statement since the restart is Supabase's own `realtime.list_changes` poll (37,560 calls, 393 s). Its cost scales with WAL volume and with the number of subscriptions, not with our query shapes. Measure it per run; reduce it only by writing less (the `ringside_containment_sample` cron at 78 ms mean, and any table published in `supabase_realtime` that no client subscribes to; `shows`, `show_announcements` and `show_messages` DO have subscribers: Browse Shows subscribes to `shows` unfiltered (`useRealTimeUpdates`, once per mount since MYK9-1363), and the announcement and message stores subscribe per active show (`show_announcements` INSERT, `show_messages` INSERT and UPDATE, filtered by `show_id`), so trimming them from the publication breaks those features). Remove a table from the publication only after `realtime.subscription` shows no subscribers for it across a show day (memory: Realtime Publication). [EXPANDED]

Migration mechanics (memory: DB Push & Verify): [ADDED]

- One migration per PR, version picked against `origin/main` and the linked database with `pnpm qa:migrations:guard`, pushed only on the owner's request after the merge.
- Every new function: `REVOKE ALL … FROM PUBLIC, anon` and an explicit `GRANT EXECUTE … TO authenticated`; verify with `pg_proc.proacl` after the push, not from the migration text.
- Any new index is `CREATE INDEX CONCURRENTLY` in its own migration, since `entries` is written during shows.
- Regenerate `database.types.ts` in the same PR or the next one.
- Rollback for each migration is written in its header: the previous definition, copied, not re-derived.

Tests: behavioral SQL tests for every view and function change (visibility parity before and after, with a mutation check that a deliberately wrong visibility default fails a named assertion), `pnpm qa:sql-local`, the EXPLAIN timings above re-measured as the same users and recorded, and a ringside write-contention check: 55 concurrent `ringside_update_entry` calls on one show against the local stack, before and after, with the `40001` count unchanged. [EXPANDED]

### Phase 5: find the ceiling

- [ ] Step up from the Phase 2 baseline (100 → 200 → 358) on the changed code. Record the largest size that passes G9 with no Postgres restart.
- [ ] Record the ceiling on MYK9-126 as "N connected devices (R ringside) on a show of M entries, Micro".
- [ ] Only if a valid run shows Micro is still the limit after Phases 3–4, write up the compute-upgrade option for the owner. Upgrading is the owner's decision.
- [ ] Name the next bottleneck in the ceiling note: pool checkouts (`ECHECKOUTTIMEOUT`), statement timeouts (`57014`), memory (a restart), or CPU, from the run's own evidence, so an upgrade decision is about the right resource. [ADDED]
- [ ] Decide whether the harness joins a schedule (the MYK9-109 "Done when" criterion). Recommendation: a monthly owner-approved run at the recorded ceiling, never automatic, because every run is a shared-system write. [ADDED]

## Open questions [ADDED]

- **Why Postgres restarted at 08:38:05.** The logs carry no cause. Micro has 1 GB of memory and `work_mem` is 3.5 MB per sort with 60 connections, so an out-of-memory kill is the likely cause but unproven. Phase 2's first run records `pg_stat_activity` and memory from the sampler at 5 s intervals so the next restart has a cause.
- **Whether the 60 s pass should be scoped at all.** `App.tsx:221` mounts the provider with no `syncScopeId`. Scoping it to the shows a device is attending would cut more than any cadence change, but it changes what is on the device offline (memory: Replication Scopes & Traps: account surfaces never seed show replicas). Out of scope here; filed as a follow-up on MYK9-126 once Phase 3 numbers are in.

## Non-goals

- No change to G9 thresholds, or to the mix of roles within a run.
- No compute upgrade inside this plan.
- No removal of the offline fallback poll.
