# One priority-aware request scheduler per device

> **Status:** Active

Linear: MYK9-3224. Related: MYK9-3221 (message reads), MYK9-3222 (heartbeats), MYK9-3015 (table download cap), MYK9-1351/1421 (read deadline). Evidence: Codex's 2026-12-18 review of the failed 50-user Micro run (842 non-preflight REST requests in the first 10 s from 5 browsers; 62% of REST gateway timeouts were heartbeats).

## Problem

The only per-device limit is `tableDownloadLimiter` (4 table syncs at once, `ReplicationSyncProvider.tsx`). It is FIFO, has no priorities, and counts table syncs, not requests (a table sync pages). Everything else (about 378 `supabase.from/rpc/functions` call sites, 123 timers, message hooks, heartbeats, prefetch) opens requests on its own. Nothing stops a background burst from sitting in front of a score save, or from retrying into an overloaded server.

## Where it goes: the fetch chain (existing infrastructure)

All main-client traffic already passes one place, `supabaseClient.ts`: `createStepUpFetch(requestStepUp, createReadDeadlineFetch())`. Decision: add `createScheduledFetch` **between step-up and the deadline**, not innermost:

`stepUp( scheduled( readDeadline( fetch ) ) )`

so queue time never spends the 30 s read deadline (the deadline starts when the request is dispatched), and a step-up replay re-enters the scheduler at its original priority. `publicSupabase` and `createSessionBoundSupabaseClient` (no wrapper today) get the same scheduler instance. Realtime (WebSocket) is not fetch; it is out of scope except that its recovery reads go through fetch and are classed below.

Extend, don't duplicate: `createConcurrencyLimiter` (FIFO) is replaced by one priority queue in the same `providers/` area. `tableDownloadLimiter` stays only as table start ordering (shows, trials, classes, entries first) and its limit is raised to the scheduler's background limit so the two never disagree; PR C removes it if ordering proves unnecessary.

## Classification

Derived from the request, overridable by a tag:

| Class         | What                                                                                                                                           | Rule                                                                                                           |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| P1 critical   | score saves, check-ins, ringside writes, mutation-queue uploads, every POST/PATCH/DELETE, non-read RPCs, `/auth/v1/*` (token refresh), step-up | **Bypass: never queued, never counted against read lanes.** Capacity is reserved by construction.              |
| P1.5 first    | the few reads standing between the person and what they asked for: an exhibitor's dogs on the entry form (MYK9-3883)                           | Tagged with `asLeadRead`. Same lane and cap as screen; starts before queued screen reads. Keep the list short. |
| P2 screen     | reads the current screen is waiting on (RBAC, entries, classes, the open page's hooks)                                                         | Default for any untagged read, so a missed tag fails safe.                                                     |
| P3 live       | reads triggered by realtime (change refetch, subscription recovery) for what is on screen                                                      | Tagged.                                                                                                        |
| P4 background | replication passes, message threads, prefetch, past-show warmup                                                                                | Tagged.                                                                                                        |
| P5 telemetry  | heartbeats, active-user tracking, passcode validity checks, query-speed pings                                                                  | Tagged; first to be dropped under pressure.                                                                    |

Tagging: `.setHeader('x-myk9-priority', 'background')` at the few chokepoints (replication Supabase adapter, message hooks, heartbeat hooks). The scheduler reads the header and **strips it before the request leaves the browser** (no CORS change, no server change). A write can never be downgraded: the method/path rule wins over the tag.

## Scheduling

- Lanes: P2/P3 share a **screen lane** (cap S, default 6); P4/P5 share a **background lane** (cap B). Lanes are separate, so background can never consume a screen slot and a screen burst cannot starve background below its reservation.
- Inside a lane, order is P2 > P3 in the screen lane and P4 > P5 in the background lane, FIFO within a class, with **aging**: a waiter older than 5 s is promoted one class, 15 s to the front. This bounds starvation; a P5 heartbeat waiting 15 s is itself a signal and is dropped, not run late (heartbeats are idempotent and have a next tick).
- Browser connection cap is not relied on (HTTP/2 lifts it); the scheduler is the cap.

## Limits 2, 3, 4

B is evaluated at 2, 3 and 4 (and 1 as the AIMD floor). Starting hypothesis: **B = 3, S = 6**, adaptive between 1 and 4. Reasoning: today's 4 table downloads plus uncounted extras already exceeds 4 in flight; a cold first sync needs throughput (12 tables, several pages) so 2 lengthens first sync, while 4 matches the current ceiling and gives no relief. This is a hypothesis; Phase "Measure" decides it. Selection criteria: peak concurrent requests per device, cold first-sync wall time (must not worsen more than 20% on a healthy server), steady-state requests per minute, and score-save p95 under a simulated saturated server.

## Overload and retry storms (AIMD)

On a 5xx, 429, 520/503, gateway timeout or `ReadDeadlineError`, both read lanes back off, not only background. Independent review (2026-12-18) found requests queue 120 to 150 s server-side while the app gives up at 30 s, and PostgREST keeps running a read the client abandoned, so a screen read that times out and retries immediately stacks a second copy behind the first.

- **Background lane:** B halves (floor 1) and pauses for `Retry-After` or 2 s plus jitter. After 10 consecutive successes B grows by 1 up to its max.
- **Screen lane:** S halves too, but the floor is 2 so the current screen always makes progress. It recovers by 1 per 10 successes. Screen reads stay ahead of background in order; they are slowed, not demoted.
- **Timeouts are not retried at once.** A request that hit the read deadline is re-enqueued after a jittered delay (full jitter, 2 to 8 s).
- Retries by callers (queryClient 0.5 s/1 s, read-deadline retries) re-enter the queue as new requests and obey the same backpressure.
- P1 is never throttled by this state; its own backoff stays in the mutation queue.

## Owner requirements added 2026-12-18 (Richard, after the second review)

- Screen reads reduce concurrency under overload (done: screen lane AIMD, floor 2); background backs off progressively on timeouts, connection failures and overload; recovery is gradual (+1 per 10 successes).
- Jitter on every retry and pause, so devices never retry in step.
- No overlapping identical reads and cancel obsolete reads when safe (abort while queued, supersede key). Overlap is removed at the source (MYK9-3198, 3204, 3206, 3222); fetch-level coalescing was tried and dropped, see Dedup and cancellation.
- Critical writes keep priority (bypass) and background cannot starve (aging).
- **Fleet math decides the limits, not the per-device number alone.** Six screen reads times 40 browsers is 240 concurrent reads, which a Micro server cannot serve. The target is a fleet budget (for example at most about 40 to 60 reads in flight across 40 devices), so the measurement step reports per-device peak and the fleet sum, and B and S are chosen so the sum fits the server's measured safe concurrency. The screen cap therefore starts lower than 6 (hypothesis S = 3, B = 2) and the simulation tests S in {2,3,4,6} against B in {1,2,3,4}.
- **Serial baseline (from the myK9Q comparison, 2026-12-19):** the older myK9Q app syncs serially, one request in flight per device, with the screen's own reads in the same lane. The measurement matrix therefore includes a serial case (S = 1, B = 1, screen and background sharing one slot) beside the lane configurations, and reports first-sync time and screen-read latency for it. If serial meets the first-sync and score-save targets, it becomes the fleet-safe default; the lanes stay available for cases where it does not.
- Overlap with the deadline thread ("Cover every background read with a deadline"): that work owns `readDeadlineFetch.ts` (RPC name lists, deadline for every read, shared retry budget). This plan only sits above it in the chain and reuses its `isDeadlinedRead` classifier; it does not edit that file.
- No Supabase pool, timeout, memory or compute-tier changes; this is application-side only.

## Simulation result (2026-12-19; a model, not a measurement)

`requestScheduler/__tests__/limitSimulation.test.ts` runs the shipped scheduler on fake timers for 40 cold devices against a shared-capacity server model (idle read 40 ms, full speed up to 16 concurrent reads, slower beyond). Per device: 36 background table pages plus 8 screen reads. Run `pnpm vitest run limitSimulation --disableConsoleIntercept` for the table.

| Case                                                 | First sync (all devices) | Screen read p95 | Fleet reads in flight (peak) |
| ---------------------------------------------------- | ------------------------ | --------------- | ---------------------------- |
| Simultaneous start, no cap                           | 3.6 s                    | 3.4 s           | 1440                         |
| Simultaneous start, background cap 4 (today)         | 4.4 s                    | 1.2 s           | 480                          |
| Simultaneous start, S3 B2                            | 4.4 s                    | 1.4 s           | 200                          |
| Simultaneous start, S2 B1                            | 4.4 s                    | 1.2 s           | 120                          |
| Simultaneous start, serial (one lane, one in flight) | 3.6 s                    | 3.4 s           | 40                           |
| 120 s ramp, no cap                                   | 0.09 s                   | 0.04 s          | 36                           |
| 120 s ramp, S3 B2                                    | 0.72 s                   | 0.12 s          | 3                            |
| 120 s ramp, serial (one lane, one in flight)         | 1.4 s                    | 0.76 s          | 1                            |

Reading it: when everyone starts at once, any cap finishes the fleet's first sync about as fast as no cap (the server is the bottleneck either way), cuts fleet concurrency 3x to 18x, and halves screen-read latency. On a staggered start the server is idle, so a cap only adds delay (up to 16x on one device's first sync, still under 1.5 s). So a fixed low cap costs little and protects a lot, but it should not be harsher than needed.

Decision for PR B: start at S = 4 and B = 3 (a device's first sync stays under about 0.5 s on an idle server, fleet peak falls about 5x on a simultaneous start) and let the AIMD loop move both down to 1 under pressure and back up when reads are healthy. The serial case (one request in flight, screen and sync sharing one lane) has the lowest fleet load but the worst screen latency, because screen reads wait behind 36 sync pages with no priority: it is a floor the loop can approach, never the default. Two lanes with priority are what keep the open screen quick. These numbers choose what to test; PR C's load-harness comparison on the real server confirms or changes them.

## Dedup and cancellation

- **Fetch-level coalescing was built and dropped from PR B (2026-12-19).** Five agy rounds in a row found abort-semantics bugs in it (sharing one body between callers with different `AbortSignal`s, clones, listener leaks). Sharing a response below postgrest-js cannot give each caller its own abort and body lifetime cheaply. Duplicates are removed at their source instead; if measurement still shows duplicate reads, dedupe above the fetch (a keyed in-flight promise of parsed rows in the replication pass), where each caller's abort is simple.
- A queued background request whose `AbortSignal` fires is removed without sending (sync pass abort, sign-out, navigation). A tag `x-myk9-supersede: <key>` lets a newer queued request replace an older queued one (for example message threads for a show).
- Sign-out or user switch clears all queued non-P1 work, so one account's reads never run under another's token (token is read at dispatch, not at enqueue, to avoid stale auth).

## Guarantees

- **Offline-first:** the scheduler sits below IndexedDB and the mutation queue; replicas still serve reads offline. While `navigator.onLine` is false, queued background requests are rejected immediately with the same network error as today so sync marks them failed and retries on reconnect; nothing is held in memory across a reload.
- **Mutation ordering:** writes bypass the scheduler, so `MutationUploadRunner` ordering and the single-run guard are unchanged. Reads never reorder relative to a write because the app already waits on write completion before dependent reads.
- **No silent drops:** only P5 may be dropped, and only after the aging bound; every drop is a rejected promise with a typed error and a counter. P1-P4 are delayed, never dropped.
- **Deadlock freedom:** a task never holds a slot while waiting for another scheduled task (no nesting inside `run`); callers that nest (table sync inside the table limiter) hold only the outer ordering slot, which the P1 bypass makes irrelevant to writes.
- **Kill switch:** `features.requestScheduler` (default on after measurement) falls back to pass-through with counters only.

## Measuring first (before choosing limits)

1. **Observe-only mode** (PR A, no behavior change): the scheduler classifies and counts. Exposes per class: started, peak concurrent, queue wait (zero in this mode), by minute. Published as `window.__myk9RequestStats` in load/e2e builds only and read by `loadBrowserRunner` so every load session reports its own per-device peak concurrency.
2. **Baseline run** in the existing local Playwright harness against the load fixtures (no production): cold first sync, warm open, scoring screen, messages open, 5 min steady state. Record requests per class and peak concurrency.
3. **Virtual-time simulation** (unit-level, deterministic): replay the recorded request mix through the scheduler with B in {2,3,4} against a server model with fixed latency and a saturated variant (latency x10, 20% 504s), reporting first-sync time, P1 latency and retry counts. This picks B without touching production.
4. The real Micro rerun stays Richard's call, after the consolidated report.

## Rollout / PRs (after MYK9-3221 and MYK9-3222 merge)

- **PR A**: scheduler core + classification + counters in observe-only mode, unit tests (priority order, aging, cap, abort, dedup, AIMD, writes bypass). No limits enforced.
- **PR B**: enforcement behind `features.requestScheduler`, limits from the measurement, error-pressure state.
- **PR C**: tag call sites (about 40 replication files issue reads directly; the shared pager and the message and heartbeat hooks first), turn the flag on, replace `createConcurrencyLimiter` use, remove table limiter if redundant, harness mirror of the stats.
  Review: Codex (everyday tier is agy; this touches show-day writes and sync, so request `independent`).

## Risks

- A mistagged read waiting behind background work: mitigated by default P2 and by tagging only known background paths.
- Added latency from queueing on a healthy server: measured in step 3; B is raised until first sync regression is under 20%.

## Testing phase

Unit: queue order, aging promotion, lane isolation, abort-before-dispatch, abort-during-wait, dedup/clone, auth change clears queue, offline reject, AIMD halve/grow, P1 bypass under full lanes, header stripped before fetch. Integration: `supabaseClient` chain order (deadline starts at dispatch), step-up replay keeps priority. Harness: per-session peak concurrency reported. Shuffled-run check per CLAUDE.md.
