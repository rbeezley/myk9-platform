import type { Browser, BrowserContext, Page } from '@playwright/test';
import { signIn } from '../e2e/helpers/testUsers';
import { assertApplicationTarget } from './loadAppTarget';
import { runClassMaxTimeEdit } from './loadClassEdit';
import {
  buildSessionAssignments,
  type LoadSessionAssignment,
  type LoadSessionTarget,
} from './loadAssignments';
import type { LoadObservation } from './loadEvaluation';
import { loadEntryFixtureFor, LOAD_SHOWS } from './loadFixture';
import {
  assertLoadExhibitorsProvisioned,
  assignExhibitorAccounts,
  loadExhibitorEmail,
  loadExhibitorProfile,
  resolveLoadExhibitorPassword,
  signInLoadExhibitor,
} from './loadExhibitors';
import { assertCanonicalFixture } from './loadFixturePreflight';
import { LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT } from './loadClassColumns';
import { generationOptionsFor, planGeneration } from './loadGenerationPlan';
import {
  assertScopedToOwnShow,
  assertStaffCredentialsComplete,
  authenticateAndResolveScope,
  resolveStaffCredentials,
  secretaryShowsNeeded,
} from './loadStaffCredentials';
import { startLoadGeneratorSampler, type LoadGeneratorSampler } from './loadGeneratorSampler';
import { FailurePageStateCollector } from './loadFailurePageState';
import { LoadMetrics, type LoadMetricSamples } from './loadMetrics';
import { SHOW_DESK_READY_HEADING } from './loadPageMarkers';
import {
  readParkedMutationCount,
  readPendingMutationCount,
  waitForQueueDrain,
  waitForReplicatedEntry,
  waitForReplicatedEntrySync,
} from './loadReplicationProbe';
import { startLoadPlatformSampler, type LoadPlatformSampler } from './loadPlatformSampler';
import { countPersistedScores } from './loadPersistence';
import type { LoadScenario } from './loadScenario';
import { LoadSessionLifecycle } from './loadSessionLifecycle';
import { loadStartMode, type LoadStartMode } from './loadStartDistribution';
import { runSetupWithBoundedRetry, startupSlotDelayMs } from './loadStartupStagger';
import { scheduledStartDelayMs, selectShardAssignments, type LoadShard } from './loadShard';
import { VirtualUserFleet } from './loadVirtualUserFleet';
import { subscribedPercentFromEnv } from './loadVirtualUserCadenceMix';
import type { ResolvedLoadTarget } from './loadTarget';

const ENTRY_RESULT_REPLICA_VERSION_KEY = 'myk9:entry-result-replica-version';
const ENTRY_RESULT_REPLICA_VERSION = '20260620-authenticated-entry-results-view-v2';
const SESSION_PREPARATION_CONCURRENCY = 10;
/**
 * Budget for the one UI sign-in each role does per shard, in `createAuthState`.
 *
 * MYK9-463: all 16 shards reach this at job start with no stagger, so ~32 UI
 * sign-ins land at once. The E2E suite's 15s default lost shards 1 and 8 of run
 * 34394781017 outright — in a preparation phase where the surrounding waits
 * already allow 45s (`page.goto`) and 90s (replica version), and where the
 * surviving shards took between 5.5s and 54.6s to prepare contexts on runners
 * that were only ~45% busy. This matches the phase's declared navigation budget
 * instead of inheriting a spec default that nobody chose for load.
 *
 * This is NOT a verdict that slow sign-in is acceptable: the failure now carries
 * a diagnosis (see `describeSignInFailure`) so the next rehearsal records
 * whether authentication returned at all.
 */
export const AUTH_STATE_SIGN_IN_TIMEOUT_MS = 45_000;

/**
 * How the rehearsal signs in (MYK9-541).
 *
 * `retry: false` is EXPLICIT, not inferred. The sign-in ladder's total-budget
 * rule happens to exclude a 45s per-attempt budget today, but that is
 * arithmetic: it silently re-enables retries at any per-attempt budget under
 * ~21s, and 16 shards retrying in lockstep would amplify exactly the auth load
 * this rehearsal exists to measure. Exported so a unit test can pin it against
 * the real constant rather than a hardcoded 45000.
 *
 * `reuseSession: false` for the same reason: every shard must really sign in,
 * or the rehearsal stops measuring concurrent sign-ins (MYK9-1056).
 */
export const LOAD_HARNESS_SIGN_IN_OPTIONS = {
  navigationTimeoutMs: AUTH_STATE_SIGN_IN_TIMEOUT_MS,
  retry: false,
  reuseSession: false,
} as const;
const BROWSER_CONTEXT_CLOSE_TIMEOUT_MS = 2_000;
/** Kinds that score. They finish when their dogs are scored rather than holding open. */
const SCORING_WORKLOAD_KINDS: readonly string[] = ['ringside-scoring', 'scoring-correction'];

interface RunOptions {
  smoke?: boolean;
  shard?: LoadShard;
}

interface SessionResult {
  scoredEntryIds: string[];
  maxQueueDepth: number;
}

export interface BrowserLoadResult {
  startMode: LoadStartMode;
  observation: LoadObservation;
  samples: LoadMetricSamples;
  assignmentSequences: readonly number[];
  startAtMs: number;
  startedAtMs: number;
  elapsedMs: number;
}

export async function runBrowserLoad(
  browser: Browser,
  scenario: LoadScenario,
  target: ResolvedLoadTarget,
  options: RunOptions = {}
): Promise<BrowserLoadResult> {
  await assertApplicationTarget(browser, target);
  await assertCanonicalFixture();
  await assertLoadExhibitorsProvisioned();
  const metrics = new LoadMetrics();
  const failurePages = new FailurePageStateCollector(options.shard?.index ?? 0);
  const allAssignments = buildSessionAssignments(scenario, options.smoke === true);
  const assignments = options.shard
    ? selectShardAssignments(allAssignments, options.shard)
    : allAssignments;
  // Readers are the bulk of the workload and 270 Chromium contexts do not fit on
  // sixteen runners: all-browser generation needs 22.4 contexts per runner against
  // today's 6-8. Writers stay real; one reader per runner stays real so rendering
  // coverage survives. A shard over the context budget throws before any opens.
  const generation = planGeneration(assignments, generationOptionsFor(options.shard));
  const contexts: BrowserContext[] = [];
  let virtualUsers: VirtualUserFleet | undefined;
  const scoredEntryIds = new Set<string>();
  let platformSampler: LoadPlatformSampler | undefined;
  let generatorSampler: LoadGeneratorSampler | undefined;
  let maxQueueDepth = 0;
  let finalQueueDepth = 0;
  let parkedWrites = 0;
  let queueTelemetryFailures = 0;
  const lifecycle = new LoadSessionLifecycle(assignments);
  const durationMs = options.smoke ? 30_000 : scenario.durationMs;
  const startMode = options.smoke ? 'simultaneous' : loadStartMode(process.env);
  const rampUpMs = startMode === 'simultaneous' ? 0 : scenario.rampUpMs;

  try {
    generatorSampler = await startLoadGeneratorSampler({
      browser,
      shardIndex: options.shard?.index ?? 0,
      expectedStartAtMs: options.shard?.startAtMs,
    });
    // Fail closed BEFORE the reseed window is spent. A missing credential costs a
    // refused dispatch; discovering it after the barrier costs the whole approved
    // window, and a run where every staff session silently saw all four shows
    // would look like it worked.
    const staff = resolveStaffCredentials(process.env);
    assertStaffCredentialsComplete(staff);
    const supabaseUrl = requiredEnv('VITE_SUPABASE_URL');
    const anonKey = requiredEnv('VITE_SUPABASE_ANON_KEY');
    // Sixteen shards starting this block together signed ~110 grants into the two
    // shared accounts at once and lost five shards before the barrier (run
    // 48369516674). Stagger by shard, sign in one credential at a time, and retry
    // a transient failure while the barrier still leaves slack. Nothing here is
    // measured: the timed window opens at the barrier.
    if (options.shard) {
      await delay(startupSlotDelayMs(options.shard.index, options.shard.startAtMs, Date.now()));
    }
    // Each step carries its own retry budget, so a late failure replays only
    // itself instead of every earlier grant on the shared accounts.
    const step = <T>(label: string, run: () => Promise<T>): Promise<T> =>
      options.shard
        ? runSetupWithBoundedRetry(`shard ${options.shard.index} ${label}`, run, {
            startAtMs: options.shard.startAtMs,
          })
        : run();
    const staffAuth: Awaited<ReturnType<typeof authenticateAndResolveScope>>[] = [];
    for (const credential of staff.credentials) {
      staffAuth.push(
        await step(`staff sign-in ${credential.showIndex}`, () =>
          authenticateAndResolveScope(supabaseUrl, anonKey, credential)
        )
      );
    }
    // Scope comes from the database, never the fixture: manageable_show_ids()
    // resolves through four arms and one of them is club-scoped.
    assertScopedToOwnShow(staffAuth.map(entry => entry.scope));
    // Each staff browser acts as its own show's secretary (MYK9-3343), so it sees and may manage
    // that show only. One shared secretary state put every staff session on show 0's account.
    const secretaryStates = new Map<number, Awaited<ReturnType<typeof createAuthState>>>();
    for (const showIndex of secretaryShowsNeeded(generation.browser)) {
      const credential = staff.credentials.find(candidate => candidate.showIndex === showIndex);
      if (!credential) throw new Error(`No staff credential for load show ${showIndex}.`);
      secretaryStates.set(
        showIndex,
        await step(`secretary browser sign-in ${showIndex}`, () =>
          createAuthState(browser, target.baseUrl, {
            role: 'secretary',
            email: credential.email,
            password: credential.password,
            showIndex,
          })
        )
      );
    }
    // Each exhibitor session acts as its own load account (MYK9-3335), so a shard signs in only
    // the accounts its sessions use: browsers get a stored browser state, readers an API token.
    const exhibitorPassword = resolveLoadExhibitorPassword(process.env);
    // From the whole scenario, not this shard's slice: a slice would restart every shard at the
    // first account and leave most accounts idle.
    const exhibitorAccounts = assignExhibitorAccounts(allAssignments);
    const accountsFor = (sessions: readonly LoadSessionAssignment[]) => [
      ...new Set(sessions.flatMap(session => exhibitorAccounts.get(session.sequence) ?? [])),
    ];
    const exhibitorStates = new Map<number, Awaited<ReturnType<typeof createAuthState>>>();
    for (const ordinal of accountsFor(generation.browser)) {
      exhibitorStates.set(
        ordinal,
        await step(`exhibitor browser sign-in ${ordinal}`, () =>
          createAuthState(browser, target.baseUrl, {
            role: 'exhibitor',
            email: loadExhibitorEmail(ordinal),
            password: exhibitorPassword,
            ...loadExhibitorProfile(ordinal),
          })
        )
      );
    }
    const exhibitorTokens = new Map<number, string>();
    for (const ordinal of accountsFor(generation.virtualUser)) {
      exhibitorTokens.set(
        ordinal,
        await step(`exhibitor token ${ordinal}`, () =>
          signInLoadExhibitor(supabaseUrl, anonKey, ordinal, exhibitorPassword)
        )
      );
    }
    const secretaryTokens = new Map(
      staffAuth.map(entry => [entry.scope.showIndex, entry.accessToken])
    );
    const preparedSessions = await mapWithConcurrency(
      generation.browser,
      SESSION_PREPARATION_CONCURRENCY,
      async assignment => {
        // Exhibitor self-check-in is a different authorization path and a
        // different mutation from the staff check-in. Running it under staff
        // credentials would exercise the secretary path and report it as
        // exhibitor coverage.
        const storageState =
          assignment.role === 'exhibitor'
            ? exhibitorStates.get(exhibitorAccounts.get(assignment.sequence) ?? 0)
            : secretaryStates.get(assignment.target.showIndex);
        // The production bundle registers the PWA (main.tsx gates on !DEV), so each
        // fresh context would Workbox-precache the whole 41 MB manifest inside the
        // measurement window. Real devices pay that once and arrive warm; 100 cold
        // contexts would only measure the generator.
        const context = await browser.newContext({
          baseURL: target.baseUrl,
          storageState,
          serviceWorkers: 'block',
        });
        contexts.push(context);
        const page = await context.newPage();
        failurePages.watch(page);
        await metrics.attach(page);
        return { assignment, context, page };
      }
    );
    // Built after the browser contexts and hydrated before the barrier, so their
    // cold first pass is not measured as steady-state load.
    if (generation.virtualUser.length > 0) {
      virtualUsers = new VirtualUserFleet(generation.virtualUser, {
        supabaseUrl,
        anonKey,
        accessTokenFor: (role, showIndex, assignment) =>
          role === 'exhibitor'
            ? (exhibitorTokens.get(exhibitorAccounts.get(assignment.sequence) ?? 0) ?? '')
            : (secretaryTokens.get(showIndex) ?? secretaryTokens.get(0) ?? ''),
        classColumnSelect: LOAD_CLASS_AUTHENTICATED_COLUMN_SELECT,
        countEveryPass: process.env.LOAD_TEST_COUNT_EVERY_PASS === 'true',
        idScanEveryPass: process.env.LOAD_TEST_ID_SCAN_EVERY_PASS === 'true',
        subscribedPercent: subscribedPercentFromEnv(process.env),
        onSample: sample => metrics.recordVirtualUserRequest(sample),
        onApiError: observation => metrics.recordApiError(observation),
        onSkippedPass: () => metrics.recordVirtualUserSkippedPass(),
      });
      await virtualUsers.hydrate();
    }
    generatorSampler.markContextsPrepared();
    // Distributed runs sample the platform from a dedicated browser-free runner:
    // a shard that polls the database while also driving browser contexts
    // saturates itself, and that saturation invalidates the attribution.
    const collectPlatform = !options.smoke && !options.shard;
    platformSampler = collectPlatform
      ? await startLoadPlatformSampler(process.env, scenario.targets.databaseConnectionCap)
      : undefined;
    if (options.shard) await delay(scheduledStartDelayMs(options.shard));
    lifecycle.markPrepared(assertAllSessionsOpenAtStart(preparedSessions));
    // The virtual readers are sessions too. Counting only browser sessions made
    // `concurrentSessions` report 110 of 358, which the G9 gate can never accept
    // (MYK9-126). They are prepared once hydrated, and start with the barrier.
    if (virtualUsers) {
      lifecycle.markPrepared(virtualUsers.assignments);
      for (const assignment of virtualUsers.assignments) {
        lifecycle.markStarted(assignment, 'virtual');
      }
    }
    virtualUsers?.start();
    generatorSampler.markLoadStarted();
    const startedAtMs = Date.now();
    const startAtMs = options.shard?.startAtMs ?? startedAtMs;
    const endsAt = startAtMs + durationMs;

    const sessionResults = await Promise.allSettled(
      preparedSessions.map(async ({ assignment, page }) => {
        const assignmentStartsAt =
          startAtMs + (assignment.sequence / allAssignments.length) * rampUpMs;
        const delayMs = Math.max(0, assignmentStartsAt - Date.now());
        if (delayMs > 0) await delay(delayMs);
        lifecycle.markStarted(assignment);
        metrics.markWorkflowStarted(page);

        try {
          const result = await runPrimaryWorkflow(
            page,
            assignment,
            metrics,
            endsAt,
            options.smoke === true,
            entryId => scoredEntryIds.add(entryId)
          );
          lifecycle.markCompleted(assignment);
          result.scoredEntryIds.forEach(entryId => scoredEntryIds.add(entryId));
          maxQueueDepth = Math.max(maxQueueDepth, result.maxQueueDepth);
          if (!options.smoke && !SCORING_WORKLOAD_KINDS.includes(assignment.kind)) {
            await delay(connectedSessionHoldMs(endsAt, Date.now()));
          }
        } catch (error) {
          if (options.smoke) throw error;
          lifecycle.markFailed(assignment);
          await failurePages.capture(page, assignment.kind, pageRoute(page));
          metrics.recordWorkflowFailure({
            workload: assignment.kind,
            route: pageRoute(page),
            error,
          });
        } finally {
          try {
            const queueDepth = await readPendingMutationCount(page);
            maxQueueDepth = Math.max(maxQueueDepth, queueDepth);
            await waitForQueueDrain(page);
            // Await into a local, then add at once: sessions finish together, and
            // `total += await` would read the shared total before the await and lose a
            // concurrent count. Adding each count as soon as it is read keeps it if the
            // next probe fails.
            const finalDepth = await readPendingMutationCount(page);
            finalQueueDepth += finalDepth;
            const parked = await readParkedMutationCount(page);
            parkedWrites += parked;
          } catch {
            queueTelemetryFailures += 1;
          }
        }
      })
    );
    await failurePages.flush();
    const rejectedSessions = sessionResults.filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected'
    );
    if (options.smoke && rejectedSessions[0]) throw rejectedSessions[0].reason;

    // The measurement window is the SCENARIO's, not "however long the browser
    // sessions happened to last". Only a successful non-scoring session held to
    // `endsAt`; a failed one returned immediately and a scoring one skips the
    // hold, so a shard whose sessions all failed stopped its virtual readers
    // after ~90 s while a shard with one surviving reader ran the full 600 s.
    // The 2026-08-28 rehearsal produced exactly that: five shards at 600 s and
    // eleven between 85 s and 158 s, which makes every aggregate percentile an
    // average over incommensurable windows (MYK9-126).
    if (!options.smoke) await delay(connectedSessionHoldMs(endsAt, Date.now()));

    // Stamped at the workload boundary, BEFORE teardown. Everything below —
    // aborting readers, draining, reconciliation, platform stop — is not
    // generation, and folding it into elapsedMs would divide throughput by a
    // window generation never occupied. The divergence guard cannot catch that:
    // every shard overruns similarly, so the windows stay consistent and wrong.
    const scenarioElapsedMs = Date.now() - startAtMs;

    // Reconciliation/teardown is not generator load. Stop at the workload boundary.
    virtualUsers?.stop();
    if (virtualUsers) {
      // Settle polls still running at the boundary before snapshotting: stop()
      // only clears future ticks, and a 60 s cadence against a 600 s window makes
      // an in-flight request at the boundary likely rather than exotic.
      await virtualUsers.drain();
      for (const outcome of virtualUsers.outcomes({ forgiveUnpolled: options.smoke === true })) {
        if (outcome.ok) {
          lifecycle.markCompleted(outcome.assignment);
          continue;
        }
        lifecycle.markFailed(outcome.assignment);
        // evaluateLoadResult requires failedWorkflows === workflowFailures, and
        // recordWorkflowFailure otherwise fires only for browser sessions — a
        // failed reader counted on one side only would trip "lifecycle evidence
        // inconsistent" for a reason unrelated to the run.
        metrics.recordWorkflowFailure({
          workload: outcome.assignment.kind,
          route: `virtual-user:${outcome.assignment.kind}`,
          error: new Error('Virtual reader completed no successful request.'),
        });
      }
    }
    const generator = await generatorSampler.stop();
    generatorSampler = undefined;
    await metrics.settle();
    const persistence = await countPersistedScores([...scoredEntryIds]);
    const platform = await platformSampler?.stop();
    platformSampler = undefined;
    const elapsedMs = scenarioElapsedMs;
    const sessionLifecycle = lifecycle.observation();
    const observation = metrics.buildObservation({
      concurrentSessions: sessionLifecycle.preparedSessions,
      ringsideSessions: sessionLifecycle.preparedRingsideSessions,
      sessionLifecycle,
      generator,
      // A shard with no readers still records the configured share, so an
      // aggregate can tell "no readers here" from "cadence not recorded".
      virtualUserCadenceMix: virtualUsers?.cadenceMix ?? {
        configuredSubscribedPercent: subscribedPercentFromEnv(process.env),
        subscribedReaders: 0,
        sixtySecondReaders: 0,
      },
      elapsedMs,
      maxReplicationQueueDepth: maxQueueDepth,
      finalReplicationQueueDepth: finalQueueDepth,
      parkedReplicationWrites: parkedWrites,
      queueTelemetryFailures,
      expectedPersistedScores: scoredEntryIds.size,
      persistedScores: persistence.count,
      persistenceFailures: persistence.failures,
      persistenceVerification: persistence.verification,
      platform,
    });
    return {
      observation,
      startMode,
      samples: metrics.samples(),
      assignmentSequences: assignments.map(assignment => assignment.sequence),
      startAtMs,
      startedAtMs,
      elapsedMs,
    };
  } finally {
    // Unconditional: a throw before the workload boundary would otherwise leave
    // reader intervals polling the shared target after the approved window has
    // closed. Stopping is idempotent, so the happy-path call above is harmless.
    virtualUsers?.stop();
    await platformSampler?.stop().catch(() => undefined);
    await generatorSampler?.stop().catch(() => undefined);
    await closeBrowserContexts(contexts);
  }
}

export async function closeBrowserContexts(
  contexts: readonly Pick<BrowserContext, 'close'>[],
  timeoutMs = BROWSER_CONTEXT_CLOSE_TIMEOUT_MS
): Promise<void> {
  await Promise.all(
    contexts.map(async context => {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<void>(resolve => {
        timer = setTimeout(resolve, timeoutMs);
      });
      await Promise.race([
        Promise.resolve()
          .then(() => context.close())
          .catch(() => undefined),
        timeout,
      ]);
      if (timer) clearTimeout(timer);
    })
  );
}

export function assertAllSessionsOpenAtStart(
  sessions: readonly {
    assignment: LoadSessionAssignment;
    page: Pick<Page, 'isClosed'>;
  }[]
): LoadSessionAssignment[] {
  const openAssignments = sessions
    .filter(session => !session.page.isClosed())
    .map(session => session.assignment);
  const missing = sessions.length - openAssignments.length;
  if (missing > 0) {
    throw new Error(
      `${missing} prepared browser session${missing === 1 ? ' was' : 's were'} no longer open at synchronized start.`
    );
  }
  return openAssignments;
}

export async function mapWithConcurrency<T, TResult>(
  values: readonly T[],
  concurrency: number,
  mapper: (value: T, index: number) => Promise<TResult>
): Promise<TResult[]> {
  if (!Number.isInteger(concurrency) || concurrency <= 0) {
    throw new Error('Concurrency must be a positive integer.');
  }

  const results = new Array<TResult>(values.length);
  let nextIndex = 0;
  let firstError: unknown;
  const worker = async () => {
    while (firstError === undefined) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= values.length) return;
      try {
        results[index] = await mapper(values[index], index);
      } catch (error) {
        // Any worker's error stops the pool; which one is kept does not matter.
        // eslint-disable-next-line require-atomic-updates
        firstError = error;
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, values.length) }, () => worker()));
  if (firstError !== undefined) throw firstError;
  return results;
}

export function connectedSessionHoldMs(endsAt: number, now: number): number {
  return Math.max(0, endsAt - now);
}

function pageRoute(page: Page): string {
  try {
    const url = new URL(page.url());
    return `${url.pathname}${url.search}`;
  } catch {
    return page.url();
  }
}

type AuthStateAccount =
  | {
      readonly role: 'secretary';
      readonly email: string;
      readonly password: string;
      readonly showIndex: number;
    }
  | {
      readonly role: 'exhibitor';
      readonly email: string;
      readonly password: string;
      readonly showId: string;
      readonly ownEntryCount: number;
    };

async function createAuthState(browser: Browser, baseURL: string, account: AuthStateAccount) {
  const context = await browser.newContext({ baseURL, serviceWorkers: 'block' });
  const page = await context.newPage();
  try {
    const signInOptions = LOAD_HARNESS_SIGN_IN_OPTIONS;
    await signIn(page, account.email, account.password, '/shows', signInOptions);
    await page.waitForFunction(
      ({ key, value }) => localStorage.getItem(key) === value,
      { key: ENTRY_RESULT_REPLICA_VERSION_KEY, value: ENTRY_RESULT_REPLICA_VERSION },
      { timeout: 90_000 }
    );
    if (account.role === 'exhibitor') {
      // An exhibitor holds its own show, not show 0's 517 entries, so warm it on that show and
      // wait until it has at least its own entries, or its first sync lands in the timed window.
      await page.goto(`/shows/${account.showId}?tab=my-entries`, {
        waitUntil: 'domcontentloaded',
        timeout: 45_000,
      });
      await waitForReplicatedEntrySync(page, account.showId, account.ownEntryCount, true);
      return await context.storageState({ indexedDB: true });
    }
    // A secretary is warmed on the show it manages: show 0's 517 entries, or 252 on a mid show.
    const warmShow = LOAD_SHOWS[account.showIndex];
    if (!warmShow) throw new Error(`Unknown load show ${account.showIndex}.`);
    const warmFixture = loadEntryFixtureFor(account.showIndex, 1);
    await page.goto(`/at-show/${warmShow.showId}/class/${warmFixture.classId}`, {
      waitUntil: 'domcontentloaded',
      timeout: 45_000,
    });
    await waitForReplicatedEntrySync(page, warmShow.showId, warmShow.showEntryCount);
    await waitForReplicatedEntry(page, warmFixture.entryId, warmFixture.classId);
    return await context.storageState({ indexedDB: true });
  } finally {
    await closeBrowserContexts([context]);
  }
}

async function runPrimaryWorkflow(
  page: Page,
  assignment: LoadSessionAssignment,
  metrics: LoadMetrics,
  endsAt: number,
  smoke: boolean,
  onScored: (entryId: string) => void
): Promise<SessionResult> {
  const { target } = assignment;
  switch (assignment.kind) {
    // A judge works one ring, dog after dog — not across classes. The old model
    // walked each session over every class, which is what produced multiple
    // scorers per class row.
    case 'ringside-scoring':
      return runScoringSession(page, target, metrics, endsAt, smoke, onScored);

    // Same ring, same first entry as that ring's scorer: a deliberate,
    // bounded optimistic-concurrency collision.
    case 'scoring-correction':
      return runScoringSession(page, target, metrics, endsAt, true, onScored);

    case 'steward-check-in':
    case 'exhibitor-check-in':
      await runCheckIn(page, target, metrics);
      return emptySessionResult();

    // The one class-row lock holder that never goes through the entries trigger: a real
    // status change through Class Options, put back afterwards (MYK9-3343).
    case 'secretary-class-edit':
      await timedGoto(page, `/at-show/${target.showId}/class/${target.classId}`, metrics);
      await page.getByTestId('dog-card').first().waitFor();
      await runClassMaxTimeEdit(page);
      return emptySessionResult();

    case 'exhibitor-read':
      await timedGoto(page, `/shows/${target.showId}?tab=my-entries`, metrics);
      await page.getByTestId('show-my-entries').waitFor();
      return emptySessionResult();

    case 'run-order-read':
      await timedGoto(page, `/at-show/${target.showId}/class/${target.classId}`, metrics);
      await page.getByTestId('dog-card').first().waitFor();
      return emptySessionResult();

    case 'operations-read':
      await timedGoto(page, `/shows/${target.showId}/show-day`, metrics);
      await page.getByRole('heading', { name: SHOW_DESK_READY_HEADING }).waitFor();
      return emptySessionResult();
  }
}

/**
 * Dogs a single ring gets through in one scenario. Eight over ten minutes is
 * roughly one every 75 seconds, matching how a judge actually paces a class, and
 * keeps write volume per session comparable with every prior measurement.
 */
const SCORED_DOGS_PER_SESSION = 8;

async function runScoringSession(
  page: Page,
  target: LoadSessionTarget,
  metrics: LoadMetrics,
  endsAt: number,
  smoke: boolean,
  onScored: (entryId: string) => void
): Promise<SessionResult> {
  const scoredEntryIds: string[] = [];
  let maxQueueDepth = 0;
  const show = LOAD_SHOWS[target.showIndex];
  const dogCount = smoke ? 1 : SCORED_DOGS_PER_SESSION;

  for (let dogOffset = 0; dogOffset < dogCount; dogOffset += 1) {
    // Successive dogs in this ring's own class. The ring never changes: two
    // scorers on one class row is the condition this workload exists to avoid.
    const entryNumber = target.entryNumber + dogOffset * show.ringCount;
    const entryId = await runScoringEntry(page, target, entryNumber, metrics);
    scoredEntryIds.push(entryId);
    onScored(entryId);
    maxQueueDepth = Math.max(maxQueueDepth, await readPendingMutationCount(page));

    const remaining = dogCount - dogOffset - 1;
    if (remaining > 0) {
      await delay(Math.max(0, Math.floor((endsAt - Date.now()) / (remaining + 1))));
    }
  }

  return { scoredEntryIds, maxQueueDepth };
}

async function runScoringEntry(
  page: Page,
  target: LoadSessionTarget,
  entryNumber: number,
  metrics: LoadMetrics
): Promise<string> {
  const fixture = loadEntryFixtureFor(target.showIndex, entryNumber);
  await timedGoto(
    page,
    `/at-show/${target.showId}/class/${fixture.classId}/score/${fixture.entryId}`,
    metrics
  );
  await waitForReplicatedEntry(page, fixture.entryId, fixture.classId);
  const saveButton = page.getByTestId('submit-btn');
  await saveButton.waitFor({ state: 'visible', timeout: 60_000 });
  await submitQualifiedScore(page);
  // The scoresheet's own URL is /class/<id>/score/<entry>, so a bare /class/<id> match is already
  // true before the save; wait until the page has left the score route for the class page.
  await page.waitForURL(url => url.pathname.endsWith(`/class/${fixture.classId}`));
  return fixture.entryId;
}

/**
 * Runs inside the page (Playwright serialises it), so it must stay self-contained:
 * no imports and no closure over module scope.
 */
export async function clickThroughQualifiedSave(element: Element): Promise<boolean> {
  if (!(element instanceof HTMLElement)) return false;
  const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  let saveClicked = false;
  const maxTimeClicked = new Set<HTMLButtonElement>();
  element.click();

  for (let frame = 0; frame < 30; frame += 1) {
    await nextFrame();
    // A Qualified needs a time to save (MYK9-3026). The scoresheet offers one
    // "Use max time" button per area; a handler timing the dog at the class
    // limit is the cheapest valid time, and the limit itself is not over it.
    for (const button of document.querySelectorAll<HTMLButtonElement>('button')) {
      const name = button.getAttribute('aria-label') ?? button.textContent?.trim();
      if (!name?.startsWith('Use max time')) continue;
      if (maxTimeClicked.has(button) || button.disabled) continue;
      maxTimeClicked.add(button);
      button.click();
    }
    const confirm = document.querySelector<HTMLButtonElement>('[data-testid="confirm-submit-btn"]');
    if (confirm && !confirm.disabled) {
      confirm.click();
      return true;
    }
    const save = document.querySelector<HTMLButtonElement>('[data-testid="submit-btn"]');
    if (!saveClicked && save && !save.disabled) {
      save.click();
      saveClicked = true;
    }
  }
  return false;
}

async function submitQualifiedScore(page: Page): Promise<void> {
  const deadline = Date.now() + 60_000;

  while (Date.now() < deadline) {
    const qualifiedButton = page.getByTestId('result-Q');
    const visible = await qualifiedButton
      .waitFor({ state: 'visible', timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    if (!visible) continue;
    const qualifiedButtonHandle = await qualifiedButton.elementHandle();
    if (!qualifiedButtonHandle) continue;

    const submitted = await qualifiedButtonHandle.evaluate(clickThroughQualifiedSave);
    if (submitted) return;
    await delay(100);
  }

  throw new Error('Expected the scoring result to remain actionable through confirmation.');
}

async function runCheckIn(
  page: Page,
  target: LoadSessionTarget,
  metrics: LoadMetrics
): Promise<void> {
  const fixture = loadEntryFixtureFor(target.showIndex, target.entryNumber);
  await timedGoto(page, `/at-show/${target.showId}/class/${fixture.classId}`, metrics);
  await waitForReplicatedEntry(page, fixture.entryId, fixture.classId);
  const dogCard = page
    .getByTestId('dog-card')
    .filter({ hasText: String(fixture.armband) })
    .first();
  await dogCard.waitFor({ state: 'visible', timeout: 60_000 });
  await dogCard.locator('[title="Change check-in"]').click();
  // The tile reads "Checked in" (MYK9-2460); an older deploy under test reads "Checked-in".
  const checkedInButton = page.getByRole('button', { name: /^Checked[ -]in$/ });
  await checkedInButton.waitFor({ state: 'visible', timeout: 20_000 });
  await checkedInButton.click();
}

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required to drive API-level virtual readers.`);
  return value;
}

function emptySessionResult(): SessionResult {
  return { scoredEntryIds: [], maxQueueDepth: 0 };
}

async function timedGoto(page: Page, path: string, metrics: LoadMetrics): Promise<void> {
  const startedAt = performance.now();
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  metrics.recordPageDuration(performance.now() - startedAt);
}

function delay(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}
