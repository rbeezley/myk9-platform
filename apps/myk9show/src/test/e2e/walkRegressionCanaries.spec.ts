import { test, expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { captureRestAuth, dataAbsent, requireRead, type RestAuth } from './helpers/liveCanary';
import {
  installSharedStagingWriteGuard,
  summarizeSharedStagingWriteLedger,
  type SharedStagingWriteLedgerEntry,
} from './helpers/sharedStagingWriteGuard';
import { openAllShowRows } from './helpers/myShowsRows';
import { signInAsExhibitor, signInAsSecretary } from './helpers/testUsers';
import {
  confirmedJudgeNames,
  expectJudgesInSearch,
  expectJudgesOnOpeningView,
  type ShowJudgeRow,
} from './helpers/walkCanarySchedule';

/**
 * Walk regression canaries (MYK9-730).
 *
 * The secretary and exhibitor task walks re-verify fixed findings by hand once
 * a week. A fact they verified can regress the next day and nothing notices
 * until the next walk: MYK9-381 was verified fixed on 2026-09-06, a migration
 * dropped the column it read on 2026-09-12, and every exhibitor schedule row
 * read "Judge TBD" again (MYK9-494). Its unit test ran on mocked rows and
 * could not see the dropped column.
 *
 * Each test here pins ONE walk-verified, user-visible fact against LIVE data:
 *
 * 1. Find a qualifying row with a ground-truth read made as the signed-in user,
 *    independent of the app's own derivation. No seed ids: the target may be
 *    shared staging (real club data) or the disposable seeded database.
 * 2. No qualifying row → `dataAbsent` (skip on shared staging, fail on the
 *    seeded Playwright Regression run).
 * 3. Otherwise the page must state the same fact, or the test fails.
 *
 * Read-only: every test installs the shared-staging write guard, and every
 * ground-truth read is a GET or a read-only RPC. New candidates arrive in the
 * walk reports' "Canary candidates" section; see docs/qa/e2e-suite-map.md.
 */

const SHOWS_TO_PROBE = 8;

async function guardAndCapture(page: Page) {
  const ledger: SharedStagingWriteLedgerEntry[] = [];
  // Strict: an RPC POST is opaque, so any RPC outside AUDIT_READ_ONLY_RPCS is
  // blocked, and ringside presence writes from /at-show are answered locally.
  // Without it an ambient writer would reach shared staging unrecorded.
  await installSharedStagingWriteGuard(page, { ledger, strictRpcWrites: true });
  const auth = captureRestAuth(page);
  return { ledger, auth };
}

/** A write the guard had to abort is worth seeing, but it is not this canary's verdict. */
function annotateBlockedWrites(ledger: SharedStagingWriteLedgerEntry[]) {
  if (ledger.length === 0) return;
  test.info().annotations.push({
    type: 'shared-staging-writes-blocked',
    description: JSON.stringify(summarizeSharedStagingWriteLedger(ledger)),
  });
}

/** What a passing canary actually checked, so a green run is evidence, not a claim. */
function noteChecked(description: string) {
  test.info().annotations.push({ type: 'checked', description });
}

const inList = (ids: readonly string[]) => `in.(${ids.join(',')})`;
const unique = <T>(values: readonly T[]) => [...new Set(values)];

// ---------------------------------------------------------------------------
// MYK9-494 / MYK9-381 (E39): a confirmed judge must never render "Judge TBD".
// ---------------------------------------------------------------------------

test('exhibitor schedule shows the confirmed judge, never "Judge TBD" (MYK9-494)', async ({
  page,
}) => {
  const { ledger, auth: capture } = await guardAndCapture(page);
  await signInAsExhibitor(page, '/exhibitor/entries');
  const auth = await capture.get();

  const own = await requireRead<{ show_id: string }>(
    page,
    auth,
    'view_authenticated_entry_results?select=show_id&is_own_entry=is.true&deleted_at=is.null'
  );
  let target: { showId: string; judges: Map<string, string> } | undefined;
  for (const showId of unique(own.map(row => row.show_id)).slice(0, SHOWS_TO_PROBE)) {
    const rows = await requireRead<ShowJudgeRow>(page, auth, 'rpc/get_show_judges', {
      p_show_id: showId,
    });
    const judges = confirmedJudgeNames(rows);
    if (judges.size > 0) {
      target = { showId, judges };
      break;
    }
  }
  if (!target) dataAbsent('no show the demo exhibitor entered has a confirmed, named judge');

  // A soft-deleted class keeps its assignment but has no schedule row.
  const live = await requireRead<{ id: string }>(
    page,
    auth,
    `classes?select=id&deleted_at=is.null&id=${inList([...target.judges.keys()])}`
  );
  if (live.length === 0) dataAbsent(`show ${target.showId}'s judged classes are all deleted`);

  const judges = new Map(live.map(c => [c.id, target.judges.get(c.id)!]));

  await page.goto(`/shows/${target.showId}?tab=schedule`);
  const schedule = page.getByRole('tabpanel', { name: 'Schedule' });
  await expect(schedule).toBeVisible({ timeout: 30000 });
  const opening = await expectJudgesOnOpeningView(schedule, judges);
  await expectJudgesInSearch(page, judges);
  noteChecked(
    `${judges.size} judged class(es) on show ${target.showId}, ${opening} on the opening view`
  );
  annotateBlockedWrites(ledger);
});

// ---------------------------------------------------------------------------
// MYK9-495 (E38): an entry that is owed must never be reported as paid.
// ---------------------------------------------------------------------------

interface OwnMoneyRow {
  entry_status: string | null;
  payment_status: string | null;
  payment_method: string | null;
  entry_fee: number | string | null;
  moved_from_entry_id: string | null;
  handler_id: string | null;
  registration_id: string | null;
  registration: { payment_status: string | null; handler_id: string | null } | null;
  dog: { owner_id: string | null; co_owner_id: string | null } | null;
}

// A deliberately narrow subset of what the balance counts (entryBalanceSummary),
// so every row here is owed under any reading of the rule: no move-ups, no
// waived/secretary-paid methods, no status the adapter might remap.
const OWED_ENTRY_STATUSES = new Set([
  'confirmed',
  'accepted',
  'scheduled',
  'submitted',
  'pending',
  'completed',
]);
const OWED_METHODS = new Set([null, 'online', 'cash', 'check']);

// A dog the viewer only handles on a form someone else placed is that person's debt, not the
// viewer's (MYK9-3760, MYK9-3865). RLS hides the other person's form, so its embed is null.
// Written out here rather than imported from formBalanceRule.ts, so the canary stays an
// independent check of the screen.
function isOwedByOther(row: OwnMoneyRow, viewerPersonId: string): boolean {
  const ownsDog = row.dog?.owner_id === viewerPersonId || row.dog?.co_owner_id === viewerPersonId;
  return (
    row.registration_id !== null &&
    row.handler_id === viewerPersonId &&
    row.registration?.handler_id !== viewerPersonId &&
    !ownsDog
  );
}

function isUnambiguouslyOwed(row: OwnMoneyRow, viewerPersonId: string): boolean {
  return (
    !isOwedByOther(row, viewerPersonId) &&
    OWED_ENTRY_STATUSES.has((row.entry_status ?? '').trim().toLowerCase()) &&
    row.payment_status === 'pending' &&
    Number(row.entry_fee) > 0 &&
    OWED_METHODS.has(row.payment_method) &&
    row.moved_from_entry_id === null
  );
}

function jwtSubject(bearer: string): string {
  const payload = JSON.parse(Buffer.from(bearer.split('.')[1] ?? '', 'base64url').toString());
  return String(payload.sub);
}

const cents = (text: string) => Math.round(Number(text.replace(/[$,]/g, '')) * 100);

test('an owed entry is never reported as paid on My Shows or My Payments (MYK9-495)', async ({
  page,
}) => {
  const { ledger, auth: capture } = await guardAndCapture(page);
  await signInAsExhibitor(page, '/exhibitor/entries');
  const auth = await capture.get();

  const people = await requireRead<{ id: string }>(
    page,
    auth,
    `people?select=id&auth_user_id=eq.${jwtSubject(auth.bearer)}`
  );
  const viewerPersonId = people[0]?.id;
  if (!viewerPersonId) dataAbsent('the demo exhibitor has no people row');
  const rows = await requireRead<OwnMoneyRow>(
    page,
    auth,
    'view_authenticated_entry_results?select=entry_status,payment_status,payment_method,' +
      'entry_fee,moved_from_entry_id,handler_id,registration_id,' +
      'registration:registration_id(payment_status,handler_id),dog:dog_id(owner_id,co_owner_id)' +
      '&is_own_entry=is.true&deleted_at=is.null'
  );
  const owed = rows.filter(row => isUnambiguouslyOwed(row, viewerPersonId));
  if (owed.length === 0) dataAbsent('the demo exhibitor has no pending entry with a fee');
  const owedCents = owed.reduce((sum, row) => sum + Math.round(Number(row.entry_fee) * 100), 0);
  // The exact MYK9-495 shape: a pending entry inside an order marked paid.
  const masked = owed.filter(row => row.registration?.payment_status === 'paid').length;
  test.info().annotations.push({
    type: 'owed-entries',
    description: `${owed.length} owed (${owedCents} cents), ${masked} inside an order marked paid`,
  });

  // Money owed is stated per show (MYK9-2030): Needs your attention lists each owing show
  // with its amount and one Finish paying link (MYK9-2734, MYK9-3294), and there is no
  // all-shows total row.
  const payLink = page.getByTestId('needs-attention').getByRole('link', { name: /^Finish paying/ });
  await expect(
    payLink.first(),
    `${owed.length} own entries are pending with a fee, so a show card must offer Pay`
  ).toBeVisible({ timeout: 30000 });
  // The amount must sit in the same item as the link, not anywhere on the page.
  const strip = page
    .getByTestId('attention-payment')
    .filter({ has: page.getByRole('link', { name: /^Finish paying/ }) })
    .first();
  await expect(
    strip.getByText(/\$[\d,]+\.\d{2} in entry fees due/),
    'Needs your attention states the amount owed beside its Finish paying link'
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Entry fees:/ })).toHaveCount(0);

  await page.goto('/exhibitor/payments');
  const heading = page.getByRole('heading', { name: 'Amount due' });
  await expect(heading, 'My Payments never showed an Amount due figure').toBeVisible({
    timeout: 30000,
  });
  await expect(page.getByText('Nothing is due right now.')).toHaveCount(0);
  const amount = heading.locator('xpath=following-sibling::p[1]');
  await expect(amount).toHaveText(/^\$[\d,]+\.\d{2}$/);
  const shownCents = cents((await amount.textContent()) ?? '');
  expect(
    shownCents,
    `Amount due must cover at least the ${owedCents} cents these pending entries owe`
  ).toBeGreaterThanOrEqual(owedCents);
  annotateBlockedWrites(ledger);
});

// ---------------------------------------------------------------------------
// MYK9-498 (E41, E3): My Shows lists every waiting position the database holds.
// ---------------------------------------------------------------------------

test('My Shows lists every waiting position (MYK9-498)', async ({ page }) => {
  const { ledger, auth: capture } = await guardAndCapture(page);
  await signInAsExhibitor(page, '/exhibitor/entries');
  const auth = await capture.get();

  const profiles = await requireRead<{ id: string }>(
    page,
    auth,
    `exhibitor_profiles?select=id&auth_user_id=eq.${jwtSubject(auth.bearer)}`
  );
  if (profiles.length === 0) dataAbsent('the demo exhibitor has no exhibitor_profiles row');
  // The same filter the app reads positions with (useMyWaitlistEntries).
  const positions = await requireRead<{ id: string }>(
    page,
    auth,
    `waitlist_entries?select=id&exhibitor_id=${inList(profiles.map(p => p.id))}` +
      '&status=in.(waiting,offered)'
  );
  if (positions.length === 0) dataAbsent('the demo exhibitor holds no wait list position');
  const count = positions.length;

  await page.goto('/exhibitor/entries');
  // Each place sits in its show's row (MYK9-3433 step 5), and the places arrive on their own read:
  // open every row, Past shows too, inside the retry, then count.
  await expect(page.getByTestId('entries-filter-section')).toBeVisible({ timeout: 30000 });
  await expect(async () => {
    await openAllShowRows(page);
    await expect(
      page.getByRole('region', { name: /^Waitlist offer for / }),
      `the database holds ${count} waiting position(s); each must be listed`
    ).toHaveCount(count, { timeout: 3000 });
  }).toPass({ timeout: 30000 });
  noteChecked(`${count} waiting position(s) listed`);
  annotateBlockedWrites(ledger);
});

// ---------------------------------------------------------------------------
// Secretary: the shows this account manages, for the two tests below.
// ---------------------------------------------------------------------------

async function manageableShowIds(page: Page, auth: RestAuth) {
  const rows = await requireRead<string | Record<string, string>>(
    page,
    auth,
    'rpc/manageable_show_ids',
    {}
  );
  // A SETOF uuid function answers with bare strings; tolerate the object form.
  return rows
    .map(row => (typeof row === 'string' ? row : Object.values(row)[0]))
    .filter((id): id is string => typeof id === 'string');
}

// ---------------------------------------------------------------------------
// MYK9-637 (F44): the ringside class list shows each class's real entry count.
// ---------------------------------------------------------------------------

interface ReplicatedEntryRow {
  class_id: string;
  entry_status: string | null;
  check_in_status: string | null;
  deleted_at: string | null;
}

// entryAccounting.ts: what the ringside counter's denominator counts.
const NOT_EXPECTED_TO_RUN = new Set(['withdrawn', 'scratched', 'absent', 'moved', 'not_accepted']);
const expectedToRun = (row: ReplicatedEntryRow) =>
  row.deleted_at === null &&
  !NOT_EXPECTED_TO_RUN.has((row.entry_status ?? '').trim().toLowerCase()) &&
  row.check_in_status !== 'pulled';

/**
 * MYK9-1697 (#3617) moved the count out of the button that opens the class and
 * into the card's footer: a visible "2 / 5" (aria-hidden) beside a screen-reader
 * "2 of 5 scored". Both are checked against the expected total, and neither
 * through the progress bar, which phones hide.
 */
async function expectFooterCount(row: Locator, classId: string, count: number) {
  const why = `class ${classId} has ${count} entries expected to run; its card footer must say so`;
  const outsideButton = (locator: Locator) => locator.locator('xpath=ancestor::button');

  const visible = row.getByText(new RegExp(`^\\s*\\d+ / ${count}\\s*$`));
  await expect(visible, why).toBeVisible({ timeout: 30000 });
  await expect(outsideButton(visible), `${why} (not the class button)`).toHaveCount(0);
  const scored = Number(((await visible.textContent()) ?? '').split('/')[0]?.trim());
  expect(Number.isInteger(scored), `${why}: "${await visible.textContent()}"`).toBe(true);

  // The same numbers as a screen reader hears them: a text node in the row's
  // accessibility tree, where the aria-hidden "2 / 5" is absent.
  const spoken = `${scored} of ${count} scored`;
  const spokenNode = row.getByText(new RegExp(`^\\s*${spoken}\\s*$`));
  await expect(spokenNode, why).toHaveCount(1);
  await expect(outsideButton(spokenNode), `${why} (not the class button)`).toHaveCount(0);
  expect(await row.ariaSnapshot(), why).toMatch(new RegExp(`^\\s*- text: .*\\b${spoken}\\b`, 'm'));
}

test('the ringside class list shows each class its real entry count, never "0 / 0" (MYK9-637)', async ({
  page,
}) => {
  const { ledger, auth: captured } = await guardAndCapture(page);
  await signInAsSecretary(page, '/');
  const auth = await captured.get();

  let target:
    { showId: string; trialId: string; classes: { id: string; count: number }[] } | undefined;
  for (const showId of (await manageableShowIds(page, auth)).slice(0, SHOWS_TO_PROBE)) {
    const entries = await requireRead<ReplicatedEntryRow>(
      page,
      auth,
      'view_authenticated_entry_results_replication?select=class_id,entry_status,' +
        `check_in_status,deleted_at&show_id=eq.${showId}`
    );
    const perClass = new Map<string, number>();
    for (const row of entries.filter(expectedToRun)) {
      perClass.set(row.class_id, (perClass.get(row.class_id) ?? 0) + 1);
    }
    if (perClass.size === 0) continue;
    // Section A and B classes merge into one summed card; leave them out.
    const classes = await requireRead<{ id: string; trial_id: string; section: string | null }>(
      page,
      auth,
      `classes?select=id,trial_id,section&deleted_at=is.null&id=${inList([...perClass.keys()])}`
    );
    const unmerged = classes.filter(c => !/^[ab]$/i.test((c.section ?? '').trim()));
    const first = unmerged[0];
    if (!first) continue;
    target = {
      showId,
      trialId: first.trial_id,
      classes: unmerged
        .filter(c => c.trial_id === first.trial_id)
        .map(c => ({ id: c.id, count: perClass.get(c.id) ?? 0 })),
    };
    break;
  }
  if (!target) dataAbsent('no show the secretary manages has an unmerged class with entries');

  await page.goto(`/at-show/${target.showId}`);
  const trial = page.getByTestId(`at-show-trial-${target.trialId}`);
  await expect(trial).toBeVisible({ timeout: 30000 });
  // Each class against ITS OWN row: two classes with the same count must not
  // let one of them regress to "0 / 0" behind the other.
  for (const { id, count } of target.classes) {
    await expectFooterCount(trial.locator(`li[data-class-id="${id}"]`), id, count);
  }
  noteChecked(
    `trial ${target.trialId} on show ${target.showId}: ` +
      target.classes.map(c => `${c.id}=${c.count}`).join(', ')
  );
  annotateBlockedWrites(ledger);
});

// ---------------------------------------------------------------------------
// MYK9-448: a single-registry show's report catalog offers that registry's
// forms and no other registry's.
// ---------------------------------------------------------------------------

const REGISTRY_PREFIX = { AKC: 'AKC ', UKC: 'UKC ', ASCA: 'ASCA ' } as const;
type Registry = keyof typeof REGISTRY_PREFIX;
const TRIAL_REPORT: Record<Registry, string> = {
  AKC: 'AKC Trial Secretary Report',
  UKC: 'UKC Nosework Trial Report',
  ASCA: 'ASCA Scent Detection Trial Report',
};
const isRegistry = (value: string | null): value is Registry =>
  value !== null && value in REGISTRY_PREFIX;

test("a single-registry show's report catalog holds only that registry's forms (MYK9-448)", async ({
  page,
}) => {
  const { ledger, auth: captured } = await guardAndCapture(page);
  await signInAsSecretary(page, '/');
  const auth = await captured.get();

  const showIds = (await manageableShowIds(page, auth)).slice(0, SHOWS_TO_PROBE * 4);
  if (showIds.length === 0) dataAbsent('the secretary manages no show');
  // Every trial, deleted or not: a trial the replica still holds with another
  // registry would widen the catalog for a reason this canary is not about.
  const trials = await requireRead<{ id: string; show_id: string; registry_id: string | null }>(
    page,
    auth,
    `trials?select=id,show_id,registry_id&show_id=${inList(showIds)}`
  );
  let target: { showId: string; trialId: string; registry: Registry } | undefined;
  for (const showId of showIds) {
    const own = trials.filter(t => t.show_id === showId);
    const registries = unique(own.map(t => t.registry_id));
    const [only] = registries;
    if (own[0] && registries.length === 1 && isRegistry(only ?? null)) {
      target = { showId, trialId: own[0].id, registry: only as Registry };
      break;
    }
  }
  if (!target) dataAbsent('no show the secretary manages has trials of exactly one registry');

  const foreign = Object.entries(REGISTRY_PREFIX)
    .filter(([registry]) => registry !== target.registry)
    .map(([, prefix]) => prefix);
  await page.goto(`/shows/${target.showId}/reports?trialId=${target.trialId}`);
  const cards = page.getByTestId('report-card');
  await expect(cards.first()).toBeVisible({ timeout: 30000 });

  // Before the trials resolve the catalog is deliberately the full list
  // (getReportsForRegistries' fallback), so poll until it scopes, and fail if
  // it never does. An empty read is "not open yet", never "no foreign form":
  // the first version of this test passed on an empty list.
  const readCatalog = async () => {
    await expect(cards.first()).toBeVisible();
    // The row's open button is named by its report (plus a hint on some rows);
    // the icons beside the name carry no text.
    return await cards
      .locator('button[data-report-open]')
      .evaluateAll(buttons => buttons.map(button => (button.textContent ?? '').trim()));
  };
  let names: string[] = [];
  await expect
    .poll(
      async () => {
        names = await readCatalog();
        return names.filter(name => foreign.some(prefix => name.startsWith(prefix)));
      },
      { timeout: 30000, message: `a ${target.registry}-only show listed another registry's form` }
    )
    .toEqual([]);
  expect(names.length, 'the report catalog must list reports').toBeGreaterThan(0);
  expect(names.filter(Boolean), 'every report row must be read by name').toHaveLength(
    await cards.count()
  );
  expect(names, `the ${target.registry} trial report must be offered`).toContain(
    TRIAL_REPORT[target.registry]
  );
  // MYK9-3810: the registry's trial report is required, so it shows without opening anything.
  await expect(cards.filter({ hasText: TRIAL_REPORT[target.registry] })).toBeVisible();
  noteChecked(`${target.registry}-only show ${target.showId}: ${names.length} reports offered`);
  annotateBlockedWrites(ledger);
});
