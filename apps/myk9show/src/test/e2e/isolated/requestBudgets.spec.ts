import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import {
  evaluateBudget,
  summarizePhase,
  suggestBudget,
  type BudgetFile,
  type PhaseSummary,
  type RequestEvent,
} from '../../e2e-helpers/requestBudget';
import { getIsolatedAdminClient, isIsolatedTarget } from '../helpers/isolatedFixtures';
import { signInAsExhibitor, signInAsJudge, signInAsSecretary } from '../helpers/testUsers';

/**
 * MYK9-3228: how many Supabase API requests each workflow makes, against a written budget.
 *
 * Each workflow runs in a fresh browser (cold), is reloaded with its local data kept
 * (returning), and is then left idle (steady state). The counts come from the browser's own
 * network events, so browser preflights (OPTIONS) are counted apart from API requests. Budgets
 * live in e2e-helpers/requestBudgets.json. Set REQUEST_BUDGET_REPORT=1 to write the measurement
 * (request-budgets.json, with suggested budgets) without failing.
 *
 * Isolated stack only: sign-in and the seeded show-day fixture. Read-only; nothing is submitted.
 */

const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
// Assigned to judge@myk9t.com (seed-demo.sql section 11); other Heartland classes are not.
const JUDGE_CLASS_ID = 'dec1a55e-0000-0000-0000-000000000031';
const CLOSED_GATE = /Ringside isn.t open for this show yet/i;
const REPORT_ONLY = process.env.REQUEST_BUDGET_REPORT === '1';
const SECOND = 1_000;

test.skip(!isIsolatedTarget(), 'measures the isolated stack only');
test.use({ trace: 'off', screenshot: 'off', video: 'off' });

const budgets: BudgetFile = JSON.parse(
  readFileSync(
    fileURLToPath(new URL('../../e2e-helpers/requestBudgets.json', import.meta.url)),
    'utf8'
  )
);

/** The show-day fixture show whose trial runs today, the only show a non-staff exhibitor can open in Ringside. */
async function findShowDayShowId(): Promise<string> {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(
    new Date()
  );
  const { data, error } = await getIsolatedAdminClient()
    .from('classes')
    .select('id, trials!inner(show_id, date)')
    .gte('id', 'dededede-0000-0000-0731-000000000000')
    .lt('id', 'dededede-0000-0000-0732-000000000000')
    .eq('trials.date', today)
    .is('deleted_at', null)
    .order('id')
    .limit(1)
    .single();
  if (error || !data) throw new Error(`No show-day fixture class today: ${error?.message}`);
  return (data.trials as unknown as { show_id: string }).show_id;
}

class Meter {
  readonly events: RequestEvent[] = [];
  readonly summaries: PhaseSummary[] = [];
  private phase = 'boot';

  static async attach(context: BrowserContext, page: Page): Promise<Meter> {
    const meter = new Meter();
    const cdp: CDPSession = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.requestWillBeSent', event => {
      meter.events.push({
        method: event.request.method,
        url: event.request.url,
        phase: meter.phase,
      });
    });
    return meter;
  }

  async window(name: string, action: () => Promise<unknown>, settleMs = 0) {
    this.phase = name;
    await action();
    if (settleMs) await new Promise(resolve => setTimeout(resolve, settleMs));
    this.summaries.push(summarizePhase(name, this.events));
    this.phase = 'between';
  }
}

async function conclude(meter: Meter) {
  const problems: string[] = [];
  const allReports: Array<PhaseSummary & { suggested: { maxApi: number } }> = [];
  for (const summary of meter.summaries) {
    allReports.push({ ...summary, suggested: suggestBudget(summary) });
    problems.push(...evaluateBudget(summary, budgets[summary.phase]));
  }
  console.info(JSON.stringify(meter.summaries.map(s => ({ ...s, endpoints: undefined }))));
  const out = test.info().outputPath('request-budgets.json');
  await writeFile(out, JSON.stringify(allReports, null, 2));
  await test.info().attach('request-budgets.json', { path: out, contentType: 'application/json' });
  if (!REPORT_ONLY) expect(problems).toEqual([]);
}

test.beforeEach(({ browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP request counting requires Chromium');
});

test('secretary: startup, returning, idle, open show, messages, reconnect', async ({
  page,
  context,
}) => {
  test.setTimeout(300_000);
  const meter = await Meter.attach(context, page);
  await meter.window(
    'secretary-cold-first-minute',
    () => signInAsSecretary(page, '/secretary/dashboard', { reuseSession: false }),
    60 * SECOND
  );
  await meter.window('secretary-returning-reload', () => page.reload(), 30 * SECOND);
  await meter.window('secretary-steady-idle-60s', () => page.waitForTimeout(60 * SECOND));
  await meter.window(
    'secretary-open-show',
    () => page.goto(`/shows/${SHOW_ID}`, { waitUntil: 'domcontentloaded' }),
    15 * SECOND
  );
  await meter.window(
    'secretary-messages',
    () => page.goto(`/secretary/messages/${SHOW_ID}`, { waitUntil: 'domcontentloaded' }),
    15 * SECOND
  );
  await meter.window(
    'secretary-reconnect-after-5s-offline',
    async () => {
      await context.setOffline(true);
      await page.waitForTimeout(5 * SECOND);
      await context.setOffline(false);
    },
    30 * SECOND
  );
  await conclude(meter);
});

test('judge: ringside class list and scoring sheet', async ({ page, context }) => {
  test.setTimeout(240_000);
  const meter = await Meter.attach(context, page);
  await meter.window(
    'judge-cold-class-list-first-minute',
    () => signInAsJudge(page, `/at-show/${SHOW_ID}`, { reuseSession: false }),
    60 * SECOND
  );
  await meter.window(
    'judge-open-class',
    async () => {
      await page.goto(`/at-show/${SHOW_ID}/class/${JUDGE_CLASS_ID}`, {
        waitUntil: 'domcontentloaded',
      });
      await expect(page.getByText(CLOSED_GATE)).toHaveCount(0, { timeout: 10_000 });
    },
    15 * SECOND
  );
  await meter.window('judge-steady-idle-60s', () => page.waitForTimeout(60 * SECOND));
  await conclude(meter);
});

test('exhibitor: My Entries, run schedule, wizard, idle', async ({ page, context }) => {
  test.setTimeout(300_000);
  const meter = await Meter.attach(context, page);
  await meter.window(
    'exhibitor-cold-my-entries-first-minute',
    () => signInAsExhibitor(page, '/exhibitor/entries', { reuseSession: false }),
    60 * SECOND
  );
  await meter.window('exhibitor-returning-reload', () => page.reload(), 30 * SECOND);
  const todayShowId = await findShowDayShowId();
  await meter.window(
    'exhibitor-run-schedule',
    async () => {
      await page.goto(`/at-show/${todayShowId}`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByText(CLOSED_GATE)).toHaveCount(0, { timeout: 10_000 });
    },
    15 * SECOND
  );
  await meter.window(
    'exhibitor-announcements',
    () => page.goto(`/messages/${SHOW_ID}`, { waitUntil: 'domcontentloaded' }),
    15 * SECOND
  );
  await meter.window(
    'exhibitor-registration-wizard',
    () => page.goto(`/shows/${SHOW_ID}/register`, { waitUntil: 'domcontentloaded' }),
    20 * SECOND
  );
  await meter.window('exhibitor-steady-idle-60s', () => page.waitForTimeout(60 * SECOND));
  await conclude(meter);
});
