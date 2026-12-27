# Show-day load rehearsal

This is the supported MYK9-109 load harness. It uses Chromium sessions against
the current consolidated at-show UI and its replication-backed scoring and
check-in mutations. The former fake `/api/*`, k6, Artillery, and direct-database
runners were retired because they no longer represented the application.

## Commands

Run from `apps/myk9show`:

```bash
pnpm test:load:list
pnpm test:load:unit
pnpm test:load:quick
pnpm test:load:playwright
pnpm test:load:full
```

`test:load:list` and `test:load:unit` are safe discovery/contracts. This project
uses the remote prelaunch Supabase project, so the quick smoke and full commands
require an approved remote window. They are never scheduled or run in pull
request CI.

Ordinary Vitest runs install an HTTP guard that rejects every hosted
`*.supabase.co` request before it leaves the process. Unit/component tests must
mock that boundary. Real Supabase coverage still belongs in the dedicated
Playwright/load commands above, which do not load the Vitest setup and retain
their explicit target approval gates.

Do not use one local browser process as G9 evidence. The five-session smoke is
supported locally, but two 100-session attempts saturated the local generator
before they could produce a valid Supabase result.

## Which server serves the app

`LOAD_TEST_APP_SERVER` selects it, and the two modes are not interchangeable:

| Value               | Serves                       | Used by          |
| ------------------- | ---------------------------- | ---------------- |
| `dev` (the default) | `vite` dev server            | local runs       |
| `preview`           | prebuilt bundle (`.../dist`) | the CI rehearsal |

CI sets `preview` and runs `pnpm run build` first — **`vite preview` serves
whatever is in `dist/`, so without that build step the rehearsal measures a
stale bundle or 404s.** The dev server was used until 2026-08-26 and is not
valid for G9 evidence: it ships unminified dev-mode React and transforms
modules on demand, which pegged all eight runners at 95–99.5% host CPU p95 and
invalidated backend latency attribution (run 32927274194).

Because a local run defaults to `dev`, its numbers are not comparable to CI's.

### Service workers are blocked, and what that excludes

The production bundle registers the PWA (`main.tsx` gates on
`!import.meta.env.DEV`), so every context the harness opens sets
`serviceWorkers: 'block'` — otherwise each of the 100 fresh contexts would
Workbox-precache the full 41 MB manifest inside the measurement window. Real
devices pay that once and arrive warm; 100 simultaneous cold contexts would
measure the generator, not Supabase.

**Caveat when reading a passing result.** `RingsideSessionHeartbeat` reaches
`navigator.serviceWorker.ready`, which never resolves while registration is
blocked, so the per-30s `upsert_ringside_session` write does not run during the
rehearsal. That write path is therefore **outside** G9 coverage, and a pass does
not by itself establish headroom for ringside presence traffic. This is not new
to the preview switch — the dev server never registered a worker either — but it
is now a deliberate, recorded gap rather than an accident.

## Free GitHub distributed rehearsal

`.github/workflows/load-rehearsal.yml` is the gate-closing entry point. It is
manual-only and uses sixteen standard public-repository `ubuntu-latest` runners.
Each runner serves the checked-out frontend locally, prepares 6 to 8 isolated
browser sessions (plus its share of virtual readers), connects to the same remote Supabase project, and waits for
one shared UTC start barrier. This does not require a paid runner or Vercel.
Page p95 remains informational because it includes browser-runner scheduling.
Every shard now records whole-runner CPU/memory/load, Node event-loop delay,
Chromium control latency, context-preparation time, and synchronized-start
headroom. G9 fails closed if that evidence is missing. Scoring/API thresholds
remain unchanged, but their result must be interpreted alongside the per-runner
evidence before latency is attributed solely to Supabase.
The renderer marks a runner saturated when host CPU p95 is at least 90%, memory
peak is at least 95%, event-loop p95 is at least 100 ms, browser-control p95 is
at least 1 second, or browser-control failures reach 5%. Host and browser
sampling coverage must each reach 80%. An incomplete or saturated runner makes
browser-derived backend-latency attribution invalid and prevents a G9 pass.
Create the `load-rehearsal` GitHub environment with a required reviewer before
the first dispatch so the prepare job cannot seed the remote target unattended.
Both that environment and `production-database` (no reviewers; used by the platform, shard
and cleanup jobs, and by deploys, exports and types drift) limit deployment branches to
`main` and each hold `SUPABASE_DB_PASSWORD` as an environment secret, so the password is not
a repository secret and runs from any other branch cannot read it (MYK9-3504).
The prepare job also verifies that `authenticated` can execute
`ringside_update_entry` and aborts before reseeding when scoring is disabled;
restoring that grant remains a separate operator-approved action.
GitHub only permits `workflow_dispatch` after the workflow exists on the default
branch, so merge the reviewed harness implementation before running it. That
implementation merge does not close G9 or MYK9-109; the aggregate evidence must
pass first.

The workflow requires these existing repository secrets:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_ANON_KEY
E2E_SECRETARY_EMAIL
E2E_SECRETARY_PASSWORD
E2E_DEMO_EXHIBITOR_EMAIL
E2E_DEMO_EXHIBITOR_PASSWORD
```

It also requires these repository secrets, which must be installed before
the first dispatch:

```text
SUPABASE_SERVICE_ROLE_KEY
HEADROOM_GITHUB_TOKEN
```

`SUPABASE_DB_PASSWORD` comes from the two environments above.

`HEADROOM_GITHUB_TOKEN` is a **fine-grained personal access token** with
`Actions: read-only` and `Metadata: read-only` on **all repositories**. The
concurrency ceiling below is account-wide, and the Actions-issued `GITHUB_TOKEN`
can only see the repository it runs in — `rbeezley/myK9Qv3` carries an active CI
workflow whose jobs draw from the same pool and would otherwise be invisible to
the gate. The preflight refuses to dispatch when this token is absent or cannot
enumerate every repository on the account, because "we could not see the other
repositories" and "the other repositories are idle" are indistinguishable from a
repo-scoped token and only one of them is safe (NCR-2026-08-27-01).

The prepare job requires the operator to type the approved project ref and
performs the CPU/IO telemetry preflight and canonical reseed. Sixteen shards then run 6 or 7 unique global
assignments each.

**Why sixteen and not eight.** At eight, each runner drove 12–13 Chromium
contexts on 4 vCPUs and sat at 83–89% host CPU p95 — under the 90% saturation
flag, but not enough headroom to render that many React apps, and every one of
the 100 workflows failed on element-visibility timeouts. The single-session probe
(`pnpm exec playwright test --config=playwright.readiness.config.ts`) settles
what that was: the same routes are interactive in 1.5–2.4 s alone and time out at
20–60 s under G9, so it was contention, not the application. Halving contexts per
runner buys headroom without touching the workload — the same 100 sessions and 55 (the workload until the 2026-11-17 contract)
ringside sessions, the same thresholds, duration, fixture and safety gates.

Sixteen shards plus the sampler is 17 concurrent jobs against a 20-job Free-plan
ceiling that is **account-wide across every repository**, not per-workflow or
per-run — three spare slots, where eight shards had eleven. `support-triage.yml`
alone runs every 15 minutes, and any push to `main` starts `ci.yml` (~14 jobs).
A shard that cannot get a runner starts after the barrier, throws, and burns the
whole approved reseed-and-load window, so the prepare job measures real free
capacity and refuses the window **before** the reseed. Quiesce other workflows
and avoid pushing to `main` while a rehearsal is in flight.

`max-parallel` must equal the matrix size: a throttled shard would start after
the synchronized barrier and fail the run rather than skew it.

A separate, browser-free `platform` job owns the sampler. Shard 0 owned it until
2026-08-26, and that was self-defeating: polling `pg_stat_activity` every two
seconds and the Metrics API while also driving 12-13 Chromium contexts left it
the only saturated runner in the fleet (95.3% host CPU p95 against seven healthy
siblings at 83-89%), and a saturated shard invalidates the very latency
attribution the sampling exists to support — while its own dropped samples then
fail the telemetry gate.

The sampler proves its credentials and both transports before waiting, so a bad
secret fails in seconds rather than after the barrier. It waits on the same
synchronized start, baselines 15 s ahead of it so the opening statement snapshot
excludes rehearsal traffic, and keeps sampling **150 s** past the scenario:
sessions can still be hitting the database for the 90 s queue-drain budget plus
three 20 s queue probes, and stopping earlier under-reports peak connections —
which biases toward a false PASS, because the gate only fails when connections
_exceed_ the cap.

Its artifact carries the run ID and start timestamp, and a pair that does not
match is discarded — nothing else structurally ties a separate runner's output
to this rehearsal. Unusable telemetry of any kind (absent, truncated, corrupt or
mismatched) is recorded as the G9 failure "Required platform telemetry was
missing" **without** discarding the shards' evidence, which costs an
operator-approved window to produce. Aggregation itself still throws on a
mismatched artifact, so no other caller can count a stale one, and it rejects any
shard that carries platform telemetry, so the old topology cannot creep back.

Because cleanup waits on this job, a rehearsal whose shards all fail fast still
holds the canonical reseed until the sampler finishes its window — deliberate, so
a reseed cannot land mid-snapshot.

The aggregate job
requires every matching shard artifact, concatenates sanitized raw timings for
exact global percentiles, preserves each runner's generator evidence separately,
evaluates G9 once, and uploads JSON/Markdown evidence. Session evidence reports
configured, prepared/open, started, completed, failed, and peak-active workflows;
an early workflow failure no longer reduces the prepared concurrency count.
Each workflow also records a high-resolution epoch interval, so aggregation
computes the actual cross-runner simultaneous peak instead of summing unrelated
shard-local maxima.

### Teardown: drain before reseed (MYK9-126)

Run 30554514528 reseeded while timed-out scoring was still writing through
PostgREST, which drove about 2,355 rollbacks a second until Supabase was
restarted. The separate `if: always()` cleanup job now refuses to reseed until
scoring has been aborted and has stayed quiet:

1. **Abort and drain** (`scripts/load-cleanup.ts`, `drainScoringWork` in
   `loadTeardown.ts`) cancels scoring queries that began inside the
   database-clock rehearsal ownership window, then samples every 5 s. It passes
   only when there are zero scoring workers across the target AND the
   `xact_rollback` counter stays unchanged for at least **30 s** over at least
   three samples. Any unreadable sample, or no quiet window within 180 s, fails
   the step.
2. The packet clear (which runs even if the first drain timed out) removes canonical-show emergency packet objects through the
   service-role Storage API, then their audit rows (the SQL seed refuses
   metadata-only deletion). It can take up to ten minutes.
3. **Confirm scoring is still drained before reseed** runs the same drain again,
   so a quiet window observed before the packet clear cannot authorize the
   reseed. It runs even when the first drain timed out, so scoring that was slow
   to quiet delays the restore rather than skipping it.
4. The reseed (`seed-demo.sql` alone, which removes the load fixture, MYK9-558)
   runs only when that last drain succeeded, and the postcondition is `13|0|0`.

Pre-existing scoring work is never canceled; it blocks reseeding instead. If
the last quiet-window gate fails, cleanup leaves the target for operator recovery.

### Generator headroom (MYK9-126)

The 358 / 20 workload on 16 runners places 6-8 browser contexts on each runner
(the rest are API-level virtual readers). Run 39390552156 measured every runner
HEALTHY at that density: host CPU p95 43-47%, browser-control coverage about
100%. `MAX_BROWSER_CONTEXTS_PER_RUNNER` (8, in `loadGenerationPlan.ts`) pins that
density: a shard that would drive more refuses to open any context, so a
topology change cannot silently pack runners back into saturation. During the
run, any runner that is saturated or whose host or browser-control sampling
covers under 80% fails G9 (`loadEvaluation.ts`).

## Step series (MYK9-3026)

To find the largest session count a compute size carries, run the rehearsal as a
series: dispatch `load-rehearsal.yml` at the first size with `ladder_next` set to the
sizes that follow (for example `sessions` 100, `ladder_next` `150,200,250,300`). After
each run's restore, the `ladder` job judges the evidence with `loadStepVerdict.ts` and,
only if the step passed and the restore finished, starts the next size with the
workflow's own token, pinned to the first step's commit (`ladder_sha`; a merge to main
mid-series stops the chain). The first failing step stops the series; the last passing
step is the answer. A re-run attempt never starts a next step.

**Approval.** The workflow does not bypass the `load-rehearsal` environment prompt. For
an unattended series the owner switches off "Required reviewers" on that environment
by hand before dispatching the first step, and switches it back on when the series
ends. While it is off, any run dispatched by someone with write access starts without
a prompt, so keep the window short and hold merges to main for its duration.

Step criteria are not the G9 contract: fewer than 1% failed requests (requests
only, not workflows), API and scoring-write p95 under 1 s, database CPU peak under 80%,
no statement timeouts, at least 95% of workflows finishing, and telemetry coverage the
G9 evaluator accepts (reasons are checked even when it labels the run `fail`). Anything
missing counts as a miss.

## Scenario budgets: the G9 contract

The owner set the G9 acceptance contract on **2026-11-17** (MYK9-109). It lives
in `loadG9Contract.ts`; changing it needs a recorded owner decision.

- **Workload:** the Normal scenario, **358 sessions, 20 of them scoring** (one
  scorer per ring), over 10 minutes with a 2-minute ramp. Earlier 100-session /
  55-ringside runs are **not comparable**, not failed.
- **Blocking targets:** throughput **at least 50 req/s**, API p95 **under 200
  ms**, scoring-write p95 **under 200 ms**, error rate **under 5%**.
- **Informational:** page-load p95, interpreted with generator health.
- **Fail closed:** a blocking metric that is missing or misses its target, or any
  other workload or loosened target, withholds PASS and the supported ceiling.
  The diagnostics stay in the evidence. `loadG9Acceptance.test.ts` proves each case.
- **Not comparable:** a reduced run (`sessions` 50, 100 or 200) that meets its
  own targets reads **NOT COMPARABLE**: no PASS, no ceiling, and the job stays
  green. A reduced run that misses a target still reads **FAIL**, so the ladder
  keeps its signal.

The other gating checks are unchanged: availability at or above 99.5%, ringside
sessions equal to the ring count, consistent session lifecycle, replication
queues drained to zero with complete queue telemetry, scored rows reconciled,
CPU, IO, `pg_stat_activity` peak connections versus the verified cap, and
`pg_stat_statements` deltas supplied, and generator evidence complete and
unsaturated on every runner.

### The scenario ladder, and why only the first rung runs here

Peak and Stress (`gate: null`, informational) scale the exhibitor readers 2x and
4x. They are defined for completeness and are not part of G9.

The 16 shards plus the sampler are 17 concurrent jobs against a **20-job
ceiling that is account-wide, not per-workflow**. More runners do not fit on the
free plan, which is why the readers run as virtual users and only writers plus
one reader per runner use real browsers.

**Do not rebuild a request-level generator to get around the runner ceiling.**
The fake `/api/*`, k6, Artillery and direct-database runners were retired for
exactly one reason — they stopped representing the application — and a synthetic
generator that outruns the browsers would measure something other than what
users experience. That trade was already made once.

For calibration: 100 concurrent sessions against a 516-entry show is roughly one
live session per five entries, counting secretaries, stewards, judges and the
fraction of exhibitors actually looking at a phone at any given moment. The gate
number is already generous relative to a real show day.

## Target safety

Every executable run requires an explicit mode and allowlist. The approved
remote prelaunch project requires:

```text
LOAD_TEST_MODE=staging|e2e
LOAD_TEST_APPROVED_PROJECT_REFS=<project-ref>
LOAD_TEST_SUPABASE_PROJECT_REF=<project-ref>
LOAD_TEST_CLOUD_APPROVED=true
LOAD_TEST_COMPUTE_TIER=<verified tier>
SUPABASE_DB_URL=<operator-provided passwordless connection URL>
SUPABASE_DB_PASSWORD=<operator-provided password>
SUPABASE_SERVICE_ROLE_KEY=<operator-provided Metrics API credential>
```

Obtain explicit operator approval for the named prelaunch project, reseed
window, load window, and telemetry access before running. Never commit
credentials, storage state, database headers, or raw provider exports.

## Fixture lifecycle

`supabase/seed-load-fixture.sql` creates 63 deterministic load dogs across the
eight non-finalized demo classes: 504 load entries on top of the 13 hand-authored
entries `supabase/seed-demo.sql` seeds, plus the three mid-size load shows. It is
opt-in since MYK9-558: apply it AFTER `seed-demo.sql`, and rerun `seed-demo.sql`
alone to remove it. It excludes the finalized/released class and aborts unless
the show total is exactly 517. Before an approved rehearsal run both files and
verify `517|504|0`; afterwards run `seed-demo.sql` alone and verify `13|0|0`.
The prepare job of `load-rehearsal.yml` applies both files itself, then the two rehearsal-only files below.
It also applies `supabase/seed-load-demo-show-day.sql`, which dates the demo show on show day and
marks the four load shows' entries as already emailed with the paper packet off, so a rehearsal sends
no confirmation, reminder or packet email for them. `seed-demo.sql` marks its own accepted entries
the same way, so the restore is quiet too, and the entry-rush fixture switches off its show's
acceptance email (MYK9-3377). `stripe-webhook` also skips the receipt
for a test-mode checkout by a load account, once that function is deployed.

### Why the seeded rows are aged (MYK9-3608)

A reseed stamps every row with the same fresh `updated_at`. A device re-reads whatever changed since
its newest row, less a 30 to 60 second margin, so straight after a reseed every row was inside the
margin and each "what changed" read returned whole tables on every pass: 517 entry results, 264
dogs, 792 registrations, 266 armbands. No real show looks like that, except briefly after a bulk
change, and it added 1 to 2 MB of false load per device per pass. `supabase/seed-load-age-rows.sql`
runs after the other seed files and spreads the seeded rows into the past two minutes apart. The
entry-results view also dates an entry by the tied people and profiles, the privacy epoch and the
reader's last role change or expiry. People and profiles are never written, so the file fails the
run if a seeded row is still fresh or one of those changed in the last 7 minutes (run again later).
Only rows a reseed rewrites are aged: the permanent club demo and show-day fixture shows are left
alone, so an account in one of those still re-reads that small show. The restore stamps the seeded
rows fresh again. Runs from workload `g9-readers-6` on are therefore not comparable with earlier
ones.

The browser runner scores deterministic entries through the live scoresheet,
changes check-in through the live status dialog, samples request/page metrics,
observes replication queue drain, and reconciles scores against persisted rows.

## Platform evidence

The runner samples `pg_stat_activity` every two seconds and calculates
`pg_stat_statements` deltas from `SUPABASE_DB_URL`. It also samples the official
Supabase Prometheus Metrics API for CPU and disk-busy deltas. Passwords are
passed through process environment only and never appear in arguments or
evidence. Missing samples fail G9. The generated Playwright attachment and timestamped
OpenSpec JSON/Markdown records include request/error/availability metrics,
`40001` count and rate over all scoring attempts, retry outcomes, queue depth,
persistence reconciliation, target tier, statement deltas, and platform
evidence. Missing G9 metrics fail closed.

Supabase CPU and IO are carried in the aggregate artifact as a series, not only
as peaks (`loadPlatformResources.ts`): one sample per scrape, each the average
utilization over its interval, with mean, p95, peak and the number of samples
at or above 90% CPU. The evidence Markdown lists every sample as an offset into
the load window, and the step summary shows CPU and IO beside connections,
throughput and the latency targets. The series is diagnostic: the gate still
reads the peaks and the coverage rule above.

### Memory, swap, disk wait and start shape (MYK9-3223)

The raw `cpuPercent` gate field counts every non-idle CPU mode, so disk-wait
time reads as processor use. It is unchanged, so runs stay comparable. Beside it
the evidence now has a "Memory, swap, disk wait and disk" section
(`loadPlatformPressure.ts`), read from the same Metrics API response with no
extra request: CPU executing (user and system) apart from disk wait and
hypervisor steal, memory available and committed, swap used and swap-in/out
rates, major page faults, out-of-memory kills, and read/write throughput of the
busiest disk. Counters that went backwards are flagged as resets, intervals
that span a lost sample as gaps, and absent metrics as missing.

Supabase refreshes these counters once a minute, so the sampler polls every 15 s
and closes an interval only when the CPU counters move (MYK9-3353). A repeated
answer is not a loss. Resource coverage is the share of the load window, in
one-minute slots, measured by intervals of 150 s or less; a longer interval still
gives its average but does not count, and counters that stop moving count for
nothing. Memory and swap as they were before load are reported beside the peaks.

"How sessions started" reports the measured start offsets separately for real
browsers and virtual readers, and states that every session was prepared and
warm before the first start. The default start is unchanged (browsers ramped
over the scenario's ramp, virtual readers at the barrier). Set
`LOAD_TEST_START_MODE=simultaneous` for the separate scenario in which every
browser starts at the barrier. The runner refuses unknown values.

### Connections by source (MYK9-3608)

Memory on the instance follows the number of open API connections, about one private copy of the
schema and its query plans each, not the number of users. `platform.json` therefore carries
`databaseActivity.connectionSeries`: every 15 s, the open connections to the database grouped by
role and application, taken from the 2 s probe. `databaseActivity.apiPoolMax` is the API's
connection limit from the Metrics API's `pgrst_db_pool_max`. When the response does not carry it,
the report says so: read "Connection Pool initialized with a maximum size of N connections" in the
API log.

### Request traffic, database waits and comparing runs (MYK9-3229)

The evidence adds "Browser request traffic" (`loadRequestTraffic.ts`) and
"Database activity" (`loadPlatformDatabase.ts`). Everything in them is measured:

- **Per browser device**: API requests, requests in its first minute, and the
  peak in flight at once. **Across browsers**: peak in flight in any one second
  (shard peaks in the same second add). **Per endpoint**: path only (`rest/dogs`,
  `rpc/get_shows_judges`), never ids or query strings. CORS preflights are counted
  apart and excluded from every figure. **Cancellations** are tallied by the
  browser's reason (cancelled by the page, aborted, blocked, network error).
- **From Postgres**: statements running at once and, of those, blocked on a
  lock, I/O or buffer (the existing two-second probe, same single query), and
  growth of rollbacks, deadlocks, temp files and conflicts from `pg_stat_database`.
- **Not covered**: API readers (virtual users) are in the run's request totals
  but not in per-device or in-flight figures. SQL cannot see requests queued for a
  pooled connection, HTTP 504s, or statements cancelled by `statement_timeout`; the
  report says so on every run. Read them from Supabase logs for the run window
  (`Logs > API Gateway` filtered to status 504, and `Logs > Postgres` for
  `canceling statement due to statement timeout` and `remaining connection slots`).

**Comparing runs.** The comparison workload is 50 sessions (40 browsers and 10
API readers), the same role mix, browsers ramped over the scenario's 120 s ramp,
warm devices, the same thresholds. The workflow's `start_mode` input is `ramped`
by default and carries through a step series; `simultaneous` starts every browser
at the barrier. Both reports show the configured mode alongside measured start
times. A simultaneous dispatch cannot establish the ramped G9 ceiling, even if
browser starts spread out. The report uses the start mode recorded by each
shard and rejects disagreements or partially recorded modes. Older shards without
this field show `not recorded` and retain the measured comparison.

After a forced workflow cancellation, verify that the cleanup job completed.
If GitHub itself prevented cleanup from running, manually restore the approved
target with the canonical reseed (`seed-demo.sql` alone) and verify `13|0|0`
before leaving the load window.

## Reader parity with real phones (MYK9-3208)

API virtual readers stand in for phones, so they must not do more or less than a phone does. Pinned
by `loadReaderParity.test.ts`: a reader runs the app's four table downloads at a time (not all nine
at once), an exhibitor reader asks for the armbands of its attended show only (MYK9-3018), and every
shard drives one browser reader of each kind (My Entries and the run order) while writers stay
all-browser within the eight-context budget. Not modelled, and printed in every report: realtime
channels, per-person identity (one identity per role and show), and painting. The initial download
happens before the start barrier, so it is outside the measured window; the cold-start burst is the
entry-rush test. Every report prints `LOAD_WORKLOAD_VERSION` (`loadWorkloadVersion.ts`); raise it when a
change alters reader requests or the browser sample, and never read a result across versions as an
app change. Browser traces against modelled requests need a hosted run, which waits for the operator.

### Class bundle switch (MYK9-3244)

The rehearsal and entry-rush workflows take a `class_bundle` input (`off` by default). `on` builds
the browsers' app with `VITE_CLASS_BUNDLE=true` and turns on the readers' twin
(`loadVirtualUserClassBundle.ts`), so a cold device reads trials and classes through
`replication_class_bundle` (two calls) instead of per table. Production keeps `features.classBundle`
off; the switch exists only to measure it. As in the app, the counts call and the rows call fall back
independently, and bundled classes are re-enriched with the reader's own reads when an invalidation
lands during the rows call. Warm readers and browsers never meet the bundle, so in the standard
rehearsal it moves only the pre-barrier download. Every report (rehearsal, entry rush, idle probe)
records the effective setting (`loadClassBundleOn`): `g9-readers-6+class-bundle` when on. Compare
runs only at the same setting.

## Known coverage caveats

The harness runs with `serviceWorkers: 'block'` (`load-request-phases.spec.ts`,
`load-readiness.spec.ts`, pinned by `loadDiscovery.contract.test.ts`), so every
rehearsal session is a device with **no service worker at all**. Two
consequences:

- Nothing the harness measures exercises the push path — subscription lookup,
  the `push_subscriptions` upsert, or any code that assumes a registration.
  A rehearsal cannot produce evidence about push behaviour under load.
- The rehearsal reaches the ringside heartbeat's push-independent fallback on
  every session rather than the normal `upsert_ringside_session` path, so the
  presence/heartbeat load it generates is not representative of a real
  show-day mix. Read heartbeat-derived numbers with that in mind.

This is also how a pre-existing bug surfaced during the #1812 rehearsal:
`getExistingSubscription()` used to throw on a device with no
`navigator.serviceWorker`, which killed the whole heartbeat before that
fallback and left revoked ringside passcodes working indefinitely (fixed in
#1813). Blocking service workers makes that class of assumption visible here
first — treat a heartbeat anomaly in a rehearsal as a real finding, not a
harness artifact.

## Entry-opening rush fixture (MYK9-3024)

`supabase/seed-entry-rush-fixture.sql` creates one clearly named test club (Stripe test-mode
sandbox row only), one show with entries open, one trial and four classes, two of them limited to
40 entries so the full-class and waitlist paths run. `scripts/entry-rush-fixture.ts seed <n>` then
creates up to 400 test exhibitors (`rush-exhibitor-NNN@myk9t.com`, one shared test password from
`RUSH_EXHIBITOR_PASSWORD`) with one to three dogs each. About 70% enter one or two dogs and 30%
three; about 10% are marked to retry mid-flow.

`cleanup` removes the rush show's entries, show, club, dogs, people and auth accounts, each statement
scoped to the rush ids or the exact generated address set (001 to 400), and `verify-clean` runs a
count query that must read all zeros. Payment history (orders, fulfilments, show payments, refund
requests) is immutable and refunds are never automatic, so cleanup refuses to run while any exists;
a paid rehearsal is torn down with `teardown` (below). The script targets either `local` (loopback database and auth URL) or an approved hosted project
(PR 3a): the ref must be on `LOAD_TEST_APPROVED_PROJECT_REFS`, not on
`LOAD_TEST_DENIED_PROJECT_REFS`, with `LOAD_TEST_CLOUD_APPROVED=true`, and `SUPABASE_DB_URL` must
equal exactly the pinned pooler URL for that ref. psql is driven from explicit connection parts
(`verify-full` against the pinned CA for hosted). It proves the service-role key before it commits
anything.

### Exhibitor driver, reconciliation and paid teardown (PR 2)

`pnpm test:load:entry-rush` runs one runner's share of a step (`RUSH_STEP` 50/100/200/300/400,
optional `RUSH_SHARD_COUNT`/`RUSH_SHARD_INDEX`/`RUSH_RUN_ID`/`RUSH_START_AT`). Each exhibitor is a
real browser (owner decision 2026-12-14): it signs in, opens the show and its entry form, picks its
dogs, goes back once if it is one of the ~10% retriers, picks one limited and one open class per dog
(a full limited class files a free waitlist request), and pays on Stripe's hosted test-mode
Checkout with the published test card. At most `RUSH_CONTEXT_LIMIT` (default 7) flows run per
runner, so the 300 and 400 steps arrive over 5 and 6 minutes and the artifact records each flow's
planned and actual start (the achieved arrival rate). Every failed stage counts once as a failed
read or write, and each class pick is a counted write. Stripe's own page time (from the navigation
commit) is recorded but excluded from the submit and checkout targets.
`STRIPE_TEST_SECRET_KEY` must be an `sk_test_` key, and `MYK9_E2E_STRIPE_WEBHOOK_SECRET` is required
up front. The runner delivers the event Stripe recorded
to the local webhook, as the Nightly suite does, and the spec first proves the sandbox has no
shared webhook endpoint. A hosted target (staging or e2e mode) uses Stripe-managed delivery
instead (`RUSH_WEBHOOK_DELIVERY=stripe`, the only value a hosted run accepts): the runner delivers
nothing, and before any card is typed the spec proves the sandbox has exactly one enabled webhook
endpoint, the hosted project's own `stripe-webhook`, and that the Checkout Session belongs to the
runner's test sandbox. Registering that endpoint is an operator action in the Stripe dashboard. The
app must not be served on `http://localhost:5173`, the origin Stripe's return stub answers. A
hosted run never starts without the owner's go.

Targets are the issue's (owner decision 2026-12-14): page p95 under 2 s, submit under 4 s,
checkout under 8 s, errors under 1% for reads and 0.5% for writes (`evaluateRushStep`); a value
exactly at a target fails.

`entry-rush-fixture.ts reconcile <ledger.json>...` checks the database (duplicate entries,
overfilled classes, waitlist order, unsettled payments, orders with no fulfilment, orders whose
charge is not the served lines plus the service fee plus the queued refund, refunds short of the
unserved lines, paid entries with no charge) and compares every runner's ledger with it: each line
ended in exactly one place, each paid checkout paid for exactly that exhibitor's lines, and
every fulfilment is claimed by some runner (so pass every runner's ledger). That is
what finds a LOST entry. Any finding fails the step.

`entry-rush-fixture.ts teardown` removes a paid rehearsal (owner decision 2026-12-14): it first
runs the ownership guard below read-only, so a show someone else used is refused before any Stripe
call; it then expires
any still-open rush Checkout Session (no money moves) and refuses on a paid session with no
fulfilment yet, then, in one transaction, refuses unless every payment record is Stripe test mode,
is provably a rush exhibitor's (fulfilment, order and refund request alike), has no refund attempt
and has finished fulfilment, and unless every cart, entry and waiting dog of the show is a rush
exhibitor's and there are no desk (cash/check) payments; lifts only the two cart-fulfilment immutability triggers; deletes the rush
show's payment history; restores the triggers; and runs the ordinary cleanup. It then proves both
triggers are enabled and every count is zero. Nothing is refunded.

### Arriving together (MYK9-3203)

`RUSH_ARRIVAL=together` (workflow input `arrival`, steps 50 and 100 only) models exhibitors waiting
for entries to open. Each runner signs its exhibitors in ahead of the start (one at a time, runners
staggered as in the show-day rehearsal, so sign-ins are not part of the test), leaves each on the
show page, and at the shared start all of them open the entry form at once. Times and error rates
count from that release; sign-in and the first show-page load are not measured.
The release never waits for a slow sign-in: whoever is not on the show page by then does not enter. The step fails if
any exhibitor was not waiting at the start or was released more than 1 s after it. Spots are held
at Pay, so Pay clicks arrive as fast as each browser gets through the form, not at one instant. A
`ramp` result and a `together` result are never compared by the capacity report.

Every run's evidence also reports CPU headroom at the peak (goal: at least 20% on Micro at 50;
reported, not judged) and database time, total and per session (MYK9-3200).

### Judging a step (PR 3b)

Set `RUSH_RECONCILE_OUT=<file>` on `reconcile` to also write a report: its violations plus a
fingerprint of the ledgers it checked (the exit status is unchanged). The aggregate refuses a report
whose fingerprint is not these shards' ledgers, shards that do not share one start time and ramp,
and results that span more than one compute tier. `pnpm exec tsx scripts/entry-rush-aggregate.ts <shard-dir> <reconcile.json>
<compute-tier> [platform.json]` then reads every runner's `entry-rush-*-shard<n>.json`, refuses
anything but one complete run of one step (every shard exactly once, the planned exhibitors adding
up to the step), judges it with `evaluateRushStep`, writes `entry-rush-result.json` and
`entry-rush-evidence.md`, and exits 1 on a failed step. `highestPassingRushStep` reports the highest
step that passed with every lower step also passing: a pass above a failure is not capacity
evidence.

### The workflow (PR 3c)

`.github/workflows/entry-rush-rehearsal.yml` (manual only) runs one step per dispatch: pick the
step (50 to 400) and the compute size the project is on now (it labels the evidence, nothing more).
It needs the `load-rehearsal` environment's reviewer approval and the project ref typed as the
confirmation, and shares the show-day rehearsal's concurrency group, so the two never run together.
Jobs: prepare (checks the secrets and that the Stripe key is `sk_test_`, the runner headroom, and
that the fixture starts empty; seeds the rush fixture), the platform sampler (window = the step's
ramp plus ten minutes, `LOAD_TEST_PLATFORM_DURATION_MS`), 16 real-browser runners at one barrier,
aggregate (reconcile, then judge; evidence goes to the job summary and the `rush-evidence`
artifact), and cleanup, which always runs: `teardown` then `verify-clean`.

Secrets it needs beyond the show-day rehearsal's: `STRIPE_TEST_SECRET_KEY` (the app's Stripe test
sandbox key, the one Nightly uses; the workflow refuses anything but `sk_test_`) and
`RUSH_EXHIBITOR_PASSWORD` (the shared password of the test exhibitors).

The rush runs on the app's Stripe test sandbox (owner decision 2026-12-14) and needs exactly one
ENABLED webhook endpoint there, which the Nightly paid journeys refuse to run beside
(`stripeWebhookEndpointGuard.ts`). So Nightly's paid runs fail while the endpoint exists: the owner
adds it just before a rush run and removes it right after. Owner setup, none of which this
workflow or its author does:

0. Look at the sandbox's webhook list first. `stripe-webhook` holds ONE platform signing secret,
   so replacing `STRIPE_WEBHOOK_SECRET` makes every endpoint with the old secret fail
   verification (400). If an enabled endpoint to the URL below already exists, reuse it: add no
   second endpoint, leave `STRIPE_WEBHOOK_SECRET` alone, make sure it is subscribed to the two
   events in step 1, and go to step 3. Only if none exists do steps 1 and 2 apply, and before
   step 2 save the current `STRIPE_WEBHOOK_SECRET` value somewhere safe.
1. In the sandbox register exactly one endpoint,
   `https://sojmvhhwsjxmfistvzbe.supabase.co/functions/v1/stripe-webhook`, subscribed to
   `checkout.session.completed` (the payments) and `customer.created` (only so step 3 can send a
   signed event the app ignores).
2. Set the production project's `STRIPE_WEBHOOK_SECRET` to that endpoint's signing secret
   (`stripe-webhook` needs it and `STRIPE_SECRET_KEY`; an old signing secret cannot verify the new
   endpoint's deliveries, so payments would succeed and never be fulfilled). Its `STRIPE_SECRET_KEY`
   must be this sandbox's key.
3. In the Stripe dashboard send a test event of a type the app ignores (for example
   `customer.created`) to the endpoint. The delivery must show HTTP 200 with `{"received":true}`:
   that is a signed event the function verified with the signing secret. A 400 "signature
   verification failed" means the secret is wrong, and payments would succeed and never be
   fulfilled; do not dispatch until it reads 200. Then run step 50 first: `prepare` refuses to seed
   unless the sandbox has that one enabled endpoint, the spec refuses to open a browser otherwise,
   and `reconcile` fails any payment that was never fulfilled.
4. After the run, remove ONLY an endpoint you created for the rush, so Nightly's paid journeys run
   again. An endpoint you reused (step 0) stays: deleting it stops checkout fulfillment. Put back
   any subscription you changed on it.
   If you replaced `STRIPE_WEBHOOK_SECRET` in step 2, put the saved old value back now, or
   checkouts that rely on the old secret stay unverifiable.

`scripts/entry-rush-capacity.ts <entry-rush-result.json>...` turns one tier's saved step results
(the `rush-evidence` artifacts) into the per-tier capacity report; it refuses two results for one
step or results from two tiers. Nothing here runs without the owner's go, and only the owner
resizes the database.
