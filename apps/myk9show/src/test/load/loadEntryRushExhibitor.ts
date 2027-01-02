/**
 * One entry-rush exhibitor in a real browser (MYK9-3024, PR 2 of 3).
 *
 * Signs in as a rush test exhibitor, opens the show and its entry form, picks the planned dogs and
 * classes (a full limited class is picked too, which files a free waitlist request), and pays on
 * Stripe's hosted TEST-MODE Checkout with Stripe's published test card. Every step is timed, every
 * read and write is counted ok or failed, and what the browser saw at the end goes in the ledger
 * that reconciliation compares with the database (loadEntryRushReconcile.ts).
 *
 * Stripe plumbing is the Nightly suite's (e2e/secretary/waitlistStripe.ts): the runner serves the
 * app on an origin stripe-checkout does not allow-list, so return URLs are re-pointed at an
 * allowed origin and answered by a stub; the driver then opens the real success page itself.
 * Stripe's own page time is recorded separately and excluded from the checkout target.
 */
import type { Browser, BrowserContext, Locator, Page } from '@playwright/test';
import { signIn } from '../e2e/helpers/testUsers';
import {
  deliverCheckoutCompleted,
  assertCheckoutSessionInSandbox,
  payOnStripeCheckout,
  routeStripeReturnThroughAllowedOrigin,
} from '../e2e/secretary/waitlistStripe';
import { RUSH_SHOW_ID, RUSH_SHOW_NAME } from './loadEntryRush';
import type { RushWebhookDelivery } from './loadEntryRushHosted';
import type { RushLedgerEntry } from './loadEntryRushReconcile';
import type {
  RushOperation,
  RushOperationKind,
  RushSessionPlan,
  RushTiming,
  RushTimingKind,
} from './loadEntryRushScenario';

export interface RushDriverOptions {
  readonly baseURL: string;
  readonly password: string;
  /** `stripe`: Stripe delivers the webhook to the registered endpoint; the runner delivers nothing. */
  readonly delivery: RushWebhookDelivery;
}

export interface RushSessionResult {
  readonly exhibitorNumber: number;
  readonly timings: readonly RushTiming[];
  readonly operations: readonly RushOperation[];
  readonly ledger: RushLedgerEntry;
  /** When the flow was due, and when it actually started (later when the context cap queued it). */
  readonly plannedAtMs: number;
  readonly startedAtMs: number;
  /**
   * Together arrivals only (MYK9-3203): whether this exhibitor was signed in and on the show page
   * when the shared start came.
   */
  readonly ready?: boolean;
}

const STEP_TIMEOUT_MS = 45_000;
const CONFIRM_TIMEOUT_MS = 60_000;
/** The success page's three titles (CheckoutSuccessPage.tsx). */
const CONFIRMED_TITLE = /^(Entry Submitted Successfully!|Added to Waitlist|Payment Refunded)$/;
/** The wizard's commit button: card ("Pay $90.00") or every class a waitlist request. */
const WIZARD_COMMIT = /^(Pay \$[\d,.]+|Join waitlist)$/;
/** /cart's Pay after a 409 at the wizard's Pay (CartSummary.tsx). */
const CART_COMMIT = /^(Pay \$[\d,.]+ and confirm entr(y|ies)|Join the waitlist)/;
/** The wizard's agreement line, on the Payment step and on /cart (EntryAgreementSection.tsx). */
const AGREEMENT_LABEL = /I have read and agree to the .* entry agreement/i;
/** ENTRY_AGREEMENT_ROW_ID in PaymentStep/types.ts, the row holding the agreement's checkbox. */
const AGREEMENT_ROW_ID = 'entry-agreement-row';

const STRIPE_URL = /^https:\/\/checkout\.stripe\.com\//;

export class RushRecorder {
  readonly timings: RushTiming[] = [];
  readonly operations: RushOperation[] = [];
  /** Set once a failed operation is counted, so a flow's failure is never counted twice. */
  private failed = false;

  /** Counts one failed operation unless this flow already counted one. */
  fail(operation: RushOperationKind, label: string): void {
    if (this.failed) return;
    this.failed = true;
    this.operations.push({ kind: operation, label, ok: false });
  }

  /** Counts one operation ok or failed, untimed; a throw is rethrown. */
  async op<T>(operation: RushOperationKind, label: string, work: () => Promise<T>): Promise<T> {
    try {
      const value = await work();
      this.operations.push({ kind: operation, label, ok: true });
      return value;
    } catch (error) {
      this.fail(operation, label);
      throw error;
    }
  }

  /** Times one step; a throw is recorded as a failed operation of that kind and rethrown. */
  async step<T>(
    timing: RushTimingKind,
    operation: RushOperationKind,
    label: string,
    work: () => Promise<T>
  ): Promise<T> {
    const started = performance.now();
    try {
      const value = await work();
      this.timings.push({ kind: timing, label, ms: Math.round(performance.now() - started) });
      this.operations.push({ kind: operation, label, ok: true });
      return value;
    } catch (error) {
      this.fail(operation, label);
      throw error;
    }
  }
}

/**
 * Clicks a checkbox only if it still reads unticked, decided and clicked in one page task. Reading
 * the state and then clicking from the runner let a slow pick land in between, so the second click
 * took the class back out and the ledger still claimed it (MYK9-3881).
 */
export function clickIfUnticked(box: Element): void {
  const off = box.getAttribute('aria-checked') !== 'true';
  const enabled =
    box.getAttribute('aria-disabled') !== 'true' && !box.hasAttribute('data-disabled');
  if (off && enabled) (box as HTMLElement).click();
}

/**
 * Ticks a Base UI checkbox and waits until it reads ticked. A one-dog account arrives with its dog
 * preselected, and a click is ignored while the previous class pick is still saving, so it is
 * retried until it sticks.
 */
async function tick(page: Page, box: Locator): Promise<void> {
  await box.waitFor({ state: 'visible', timeout: STEP_TIMEOUT_MS });
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  while ((await box.getAttribute('aria-checked')) !== 'true') {
    if (Date.now() > deadline) throw new Error('A checkbox never stayed ticked.');
    await box.evaluate(clickIfUnticked);
    await page.waitForTimeout(250);
  }
}

async function pickDogs(page: Page, rec: RushRecorder, plan: RushSessionPlan) {
  for (const dog of plan.exhibitor.dogs) {
    await tick(page, page.getByRole('checkbox', { name: `Select ${dog.callName}`, exact: true }));
  }
  await rec.step('page', 'read', 'classes-step', async () => {
    await page.getByRole('button', { name: /^Next$/ }).click();
    await page
      .getByRole('heading', { name: /^Classes for / })
      .waitFor({ timeout: STEP_TIMEOUT_MS });
  });
}

/** The ~10% who go back mid-flow: back to Dogs from Classes, then forward again. */
async function goBackOnce(page: Page, rec: RushRecorder) {
  await rec.step('page', 'read', 'retry-back', async () => {
    await page.getByRole('button', { name: /^Back$/ }).click();
    await page
      .getByRole('heading', { name: 'Choose dogs to enter' })
      .waitFor({ timeout: STEP_TIMEOUT_MS });
  });
  // The selection survives Back; only Next is pressed again.
  await rec.step('page', 'read', 'retry-forward', async () => {
    await page.getByRole('button', { name: /^Next$/ }).click();
    await page
      .getByRole('heading', { name: /^Classes for / })
      .waitFor({ timeout: STEP_TIMEOUT_MS });
  });
}

/** Each class pick writes the entry's cart, so each is a counted write. */
async function pickClasses(page: Page, rec: RushRecorder, plan: RushSessionPlan) {
  for (const dog of plan.exhibitor.dogs) {
    // The chips reuse `chip-<classId>` across dogs, so the chip is looked up inside this dog's
    // panel, by name: after a tab switch the previous dog's panel stays visible until the next
    // frame, and "the visible panel" then matches both (MYK9-3882). One dog has no tabs, so its
    // panel has no name.
    let panelName: RegExp | undefined;
    if (plan.exhibitor.dogs.length > 1) {
      panelName = new RegExp(`^${dog.callName}(\\D|$)`);
      await page.getByRole('tab', { name: panelName }).click();
    }
    const panel = page
      .getByRole('tabpanel', panelName ? { name: panelName } : {})
      .filter({ visible: true });
    for (const line of plan.lines.filter(l => l.dogId === dog.id)) {
      // A full limited class stays pickable: it files a free waitlist request.
      const id = `chip-${line.classId}`;
      await rec.op('write', 'class-pick', () =>
        tick(
          page,
          panel
            .getByRole('checkbox')
            .and(page.locator(`[id="${id}"], label:has([id="${id}"]) [role="checkbox"]`))
        )
      );
    }
  }
  // Two of one owner's dogs in one class ask who handles the second; the rush defers it.
  const clashes = page.getByTestId('handler-clashes');
  if (await clashes.isVisible()) {
    const defer = clashes.getByRole('checkbox', { name: 'Decide at the show' });
    for (let index = 0; index < (await defer.count()); index += 1) {
      await rec.op('write', 'handler-defer', () => tick(page, defer.nth(index)));
    }
  }
}

async function toPayment(page: Page, rec: RushRecorder) {
  await rec.step('page', 'read', 'payment-step', async () => {
    await page.getByRole('button', { name: /^Next$/ }).click();
    await page
      .getByRole('heading', { name: 'Payment Information' })
      .waitFor({ timeout: STEP_TIMEOUT_MS });
  });
  const card = page.getByRole('button', { name: /^Credit\/Debit Card/i });
  if (await card.isVisible()) await card.evaluate((button: HTMLElement) => button.click());
  await page.getByText(AGREEMENT_LABEL).click();
}

type CommitLanding = 'stripe' | 'waitlist' | 'cart';

/** Stages past the entry form write; the rest read. */
const STAGE_KIND: Readonly<Record<string, RushOperationKind>> = {
  classes: 'write',
  submit: 'write',
  stripe: 'write',
  confirmation: 'write',
};

/**
 * Where the commit went. Waits only for the navigation to COMMIT: Stripe's page then loads on
 * Stripe's time, which is timed separately. From /cart (the retry), /cart itself does not count.
 */
async function landing(page: Page, from: 'wizard' | 'cart'): Promise<CommitLanding> {
  await page.waitForURL(
    url =>
      STRIPE_URL.test(url.href) ||
      url.pathname === '/checkout/success' ||
      (from === 'wizard' && url.pathname.startsWith('/cart')),
    { timeout: STEP_TIMEOUT_MS, waitUntil: 'commit' }
  );
  const url = new URL(page.url());
  if (STRIPE_URL.test(url.href)) return 'stripe';
  return url.pathname === '/checkout/success' ? 'waitlist' : 'cart';
}

/** Entry submit: the wizard's commit until Stripe's page, the waitlist result, or /cart (409). */
async function submit(
  page: Page,
  rec: RushRecorder
): Promise<{ landing: CommitLanding; ms: number }> {
  const started = performance.now();
  let landed = await rec.step('submit', 'write', 'submit', async () => {
    await page.getByRole('button', { name: WIZARD_COMMIT }).click();
    return landing(page, 'wizard');
  });
  if (landed === 'cart') {
    // A spot went between Classes and Pay (spots are held only at Pay). /cart re-reads the
    // cart; pressing its Pay once is what a person does next.
    landed = await rec.step('submit', 'write', 'submit-from-cart', async () => {
      const pay = page.getByRole('button', { name: CART_COMMIT });
      await pay.waitFor({ timeout: STEP_TIMEOUT_MS });
      // Lines the wizard never filed ask for the entry agreement again on /cart (MYK9-3832), and
      // its Pay stops before any request while the box is empty (MYK9-3920).
      await agreeOnCart(page);
      await pay.click();
      try {
        return await landing(page, 'cart');
      } catch (error) {
        // stopped() logs the first line only, and Playwright's timeout message runs to several.
        throw new Error(`/cart said: ${await cartAlert(page)}. ${messageOf(error)}`);
      }
    });
  }
  return { landing: landed, ms: Math.round(performance.now() - started) };
}

/** Ticks /cart's entry agreement when it asks, once the section has finished loading. */
async function agreeOnCart(page: Page): Promise<void> {
  await page
    .getByTestId('agreement-skeleton')
    .waitFor({ state: 'hidden', timeout: STEP_TIMEOUT_MS });
  const box = page.locator(`#${AGREEMENT_ROW_ID}`).getByRole('checkbox');
  if (!(await box.isVisible())) return;
  if ((await box.getAttribute('aria-checked')) !== 'true') {
    await page.getByText(AGREEMENT_LABEL).click();
  }
}

/** The page's error line when /cart's Pay went nowhere, so a stall names its cause. */
async function cartAlert(page: Page): Promise<string> {
  const alert = page.getByRole('alert').first();
  if (!(await alert.isVisible().catch(() => false))) return '(no message on the page)';
  return ((await alert.textContent().catch(() => null)) ?? '').trim() || '(empty message)';
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function confirm(page: Page, rec: RushRecorder, path: string): Promise<number> {
  const started = performance.now();
  await rec.step('page', 'read', 'confirmation', async () => {
    if (!page.url().endsWith(path)) await page.goto(path);
    await page.getByText(CONFIRMED_TITLE).first().waitFor({ timeout: CONFIRM_TIMEOUT_MS });
  });
  return Math.round(performance.now() - started);
}

function ledgerFor(plan: RushSessionPlan, outcome: RushLedgerEntry['outcome']): RushLedgerEntry {
  const lines = plan.lines.map(line => ({ dogId: line.dogId, classId: line.classId }));
  return { exhibitorNumber: plan.exhibitor.number, lines, outcome };
}

function stopped(plan: RushSessionPlan, stage: string, error: unknown): void {
  console.warn(
    `Rush exhibitor ${plan.exhibitor.number} stopped at ${stage}: ${
      error instanceof Error ? error.message.split('\n')[0] : String(error)
    }`
  );
}

/** A browser signed in as one exhibitor. */
export interface RushBrowserSession {
  readonly context: BrowserContext;
  readonly page: Page;
}

/** A setup or flow failure, carrying the stage it happened in. */
export class RushStageError extends Error {
  constructor(
    readonly stage: string,
    cause: unknown
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'RushStageError';
  }
}

/** Signs the exhibitor in and waits for the show page. Closes its own context when it fails. */
export async function openRushSession(
  browser: Browser,
  plan: RushSessionPlan,
  options: RushDriverOptions,
  rec: RushRecorder
): Promise<RushBrowserSession> {
  let context: BrowserContext | undefined;
  let stage = 'context';
  try {
    context = await browser.newContext({ baseURL: options.baseURL, serviceWorkers: 'block' });
    const page = await context.newPage();
    stage = 'sign-in';
    await routeStripeReturnThroughAllowedOrigin(page, 'stripe-checkout');
    await rec.step('page', 'read', 'sign-in', () =>
      signIn(page, plan.exhibitor.email, options.password, `/shows/${RUSH_SHOW_ID}`, {
        navigationTimeoutMs: STEP_TIMEOUT_MS,
        retry: false,
        reuseSession: false,
      })
    );
    stage = 'show-page';
    await openShowPage(page, rec);
    return { context, page };
  } catch (error) {
    await context?.close().catch(() => undefined);
    throw new RushStageError(stage, error);
  }
}

/** From the show page: opens the entry form, enters and pays. Never throws; closes the context. */
export async function enterRushShow(
  session: RushBrowserSession,
  plan: RushSessionPlan,
  options: RushDriverOptions,
  rec: RushRecorder
): Promise<RushLedgerEntry> {
  const { context, page } = session;
  let outcome: RushLedgerEntry['outcome'] = { kind: 'failed', stage: 'start' };
  let stage = 'entry-form';
  try {
    await openEntryForm(page, rec);
    stage = 'dogs';
    await pickDogs(page, rec, plan);
    if (plan.exhibitor.retries) {
      stage = 'retry';
      await goBackOnce(page, rec);
    }
    stage = 'classes';
    await pickClasses(page, rec, plan);
    stage = 'payment';
    await toPayment(page, rec);
    stage = 'submit';
    const submitted = await submit(page, rec);

    if (submitted.landing === 'waitlist') {
      stage = 'confirmation';
      const here = new URL(page.url());
      const confirmMs = await confirm(page, rec, `${here.pathname}${here.search}`);
      rec.timings.push({ kind: 'checkout', label: 'checkout', ms: submitted.ms + confirmMs });
      outcome = { kind: 'waitlist_only' };
    } else {
      stage = 'stripe';
      const stripeStarted = performance.now();
      // Stripe's test card on Stripe's page: a failure here is a failed payment write.
      const returnPath = await rec.op('write', 'stripe-pay', async () => {
        // Before any card is typed: the session must belong to the sandbox the guards checked.
        await page.waitForURL(/^https:\/\/checkout\.stripe\.com\//, { timeout: 30_000 });
        const onPage = /\/(cs_test_[A-Za-z0-9]+)/.exec(new URL(page.url()).pathname)?.[1];
        if (!onPage) throw new Error('The Stripe page is not a test-mode Checkout Session.');
        await assertCheckoutSessionInSandbox(onPage);
        return payOnStripeCheckout(page);
      });
      rec.timings.push({
        kind: 'stripe',
        label: 'stripe-page',
        ms: Math.round(performance.now() - stripeStarted),
      });
      const sessionId = new URLSearchParams(returnPath.split('?')[1] ?? '').get('session_id');
      if (!sessionId || !/^cs_test_[A-Za-z0-9]+$/.test(sessionId)) {
        rec.fail('write', 'payment');
        throw new Error('Stripe returned without a test-mode checkout session.');
      }
      // Paid on Stripe from here on: the ledger claims this session whatever happens next.
      outcome = { kind: 'paid', sessionId };
      stage = 'confirmation';
      const confirmStarted = performance.now();
      await rec.op('write', 'payment', async () => {
        if (options.delivery === 'runner') await deliverCheckoutCompleted(sessionId);
        await page.goto(returnPath);
        await page.getByText(CONFIRMED_TITLE).first().waitFor({ timeout: CONFIRM_TIMEOUT_MS });
      });
      // Checkout start to confirmation is submit plus confirm; Stripe's own page is excluded.
      rec.timings.push({
        kind: 'checkout',
        label: 'checkout',
        ms: submitted.ms + Math.round(performance.now() - confirmStarted),
      });
    }
  } catch (error) {
    // A stage that failed outside a counted operation (dog ticks, payment controls) still counts
    // once, so an abandoned flow can never leave the error rates at zero.
    rec.fail(STAGE_KIND[stage] ?? 'read', stage);
    if (outcome.kind === 'failed') outcome = { kind: 'failed', stage };
    stopped(plan, stage, error);
  } finally {
    await context.close().catch(() => undefined);
  }
  return ledgerFor(plan, outcome);
}

/** The result of a flow that never got to the show page; counts nothing beyond what `rec` holds. */
export function failedSetupResult(
  plan: RushSessionPlan,
  rec: RushRecorder,
  stage: string,
  plannedAtMs: number,
  startedAtMs: number
): RushSessionResult {
  return {
    exhibitorNumber: plan.exhibitor.number,
    timings: rec.timings,
    operations: rec.operations,
    ledger: ledgerFor(plan, { kind: 'failed', stage }),
    plannedAtMs,
    startedAtMs,
  };
}

/** Runs one exhibitor end to end. Never throws: a failure ends the flow and is in the result. */
export async function runRushExhibitor(
  browser: Browser,
  plan: RushSessionPlan,
  options: RushDriverOptions,
  plannedAtMs: number
): Promise<RushSessionResult> {
  const startedAtMs = Date.now();
  const rec = new RushRecorder();
  let session: RushBrowserSession;
  try {
    session = await openRushSession(browser, plan, options, rec);
  } catch (error) {
    const stage = error instanceof RushStageError ? error.stage : 'context';
    rec.fail('read', stage);
    stopped(plan, stage, error);
    return failedSetupResult(plan, rec, stage, plannedAtMs, startedAtMs);
  }
  const ledger = await enterRushShow(session, plan, options, rec);
  return {
    exhibitorNumber: plan.exhibitor.number,
    timings: rec.timings,
    operations: rec.operations,
    ledger,
    plannedAtMs,
    startedAtMs,
  };
}

async function openShowPage(page: Page, rec: RushRecorder) {
  const showPath = `/shows/${RUSH_SHOW_ID}`;
  await rec.step('page', 'read', 'show-page', async () => {
    if (new URL(page.url()).pathname !== showPath) await page.goto(showPath);
    await page
      .getByRole('heading', { name: RUSH_SHOW_NAME })
      .first()
      .waitFor({ timeout: STEP_TIMEOUT_MS });
  });
}

async function openEntryForm(page: Page, rec: RushRecorder) {
  await rec.step('page', 'read', 'entry-form', async () => {
    await page.goto(`/shows/${RUSH_SHOW_ID}/register`);
    await page
      .getByRole('heading', { name: 'Choose dogs to enter' })
      .waitFor({ timeout: STEP_TIMEOUT_MS });
  });
}
