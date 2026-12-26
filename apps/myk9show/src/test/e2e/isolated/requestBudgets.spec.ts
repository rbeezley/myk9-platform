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
// Gates, role denials, load failures, empty replicas and closed windows (the wizard, whose marker is its first step, catches a closed one). A window that lands on one
// of these records a small count and would pass its ceiling, so each window also names the content it
// must show (SCREENS below).
const DENIED_OR_ERROR =
  /Ringside isn.t open|don.t have ringside access|couldn.t confirm your entries|Checking ringside access|You don.t have access|couldn.t load|couldn.t refresh|failed to load|isn.t saved on this device|not on this device yet|No classes assigned|something went wrong|page not found/i;
const DUMP_SCREENS = process.env.REQUEST_BUDGET_DUMP === '1';

interface Screen {
  path: RegExp;
  /** Content the screen must show once it has settled. */
  text: RegExp;
  /** An API request that must have been answered with a 2xx inside the window (proves the read ran and worked). */
  served?: RegExp;
}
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

/** After the settle window: the screen this window is meant to measure, showing its own content. */
async function expectScreenRendered(page: Page, window: string, screen: Screen) {
  const body = page.locator('body');
  if (DUMP_SCREENS) {
    console.info(
      `SCREEN ${window} ${page.url()} :: ${(await body.innerText()).replace(/\s+/g, ' ').slice(0, 600)}`
    );
    return;
  }
  // One snapshot, no polling: the screen must already be showing when the window closes, so a
  // late load can never finish unmetered after the count was taken. (Playwright's timeout: 0
  // means "wait forever", so these are plain synchronous matches on the snapshot.)
  const url = page.url();
  const text = await body.innerText();
  expect(url, `${window}: URL`).toMatch(screen.path);
  expect(text, `${window}: denial or error screen`).not.toMatch(DENIED_OR_ERROR);
  expect(text, `${window}: expected content`).toMatch(screen.text);
}

class Meter {
  readonly events: RequestEvent[] = [];
  readonly summaries: PhaseSummary[] = [];
  readonly answered: Array<{ url: string; status: number; phase: string }> = [];
  phase = 'boot';

  private constructor(
    private readonly page: Page,
    private readonly screens: Record<string, Screen>
  ) {}

  static async attach(
    context: BrowserContext,
    page: Page,
    screens: Record<string, Screen>
  ): Promise<Meter> {
    const meter = new Meter(page, screens);
    const cdp: CDPSession = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    const sent = new Map<string, { phase: string; method: string }>();
    cdp.on('Network.responseReceived', event => {
      const request = sent.get(event.requestId);
      // Preflights (OPTIONS) are answered 2xx even when the real read then fails.
      if (request && request.method !== 'OPTIONS') {
        meter.answered.push({
          url: event.response.url,
          status: event.response.status,
          phase: request.phase,
        });
      }
    });
    cdp.on('Network.requestWillBeSent', event => {
      sent.set(event.requestId, { phase: meter.phase, method: event.request.method });
      meter.events.push({
        method: event.request.method,
        url: event.request.url,
        phase: meter.phase,
      });
    });
    return meter;
  }

  /** Every window must name its screen: a window with none is a bug in this spec, not a pass. */
  /**
   * Counts the requests the browser starts from the moment `action` begins until the window closes,
   * then checks the screen. `settle` is a wait after the action, or `{ untilMs }` to close the window
   * a fixed time after it began (the first minute, sign-in included). The screen check runs after the
   * window closes, so its own requests are never counted.
   */
  async window(
    name: string,
    action: () => Promise<unknown>,
    settle: number | { untilMs: number } = 0
  ) {
    const screen = this.screens[name];
    if (!screen) throw new Error(`window "${name}" has no screen to verify`);
    this.phase = name;
    const started = performance.now();
    await action();
    const wait =
      typeof settle === 'number' ? settle : settle.untilMs - (performance.now() - started);
    if (wait < 0) throw new Error(`window "${name}": the action alone outlasted the window`);
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    const events = this.events.filter(event => event.phase === name);
    const answered = this.answered.filter(r => r.phase === name);
    this.phase = 'between';
    this.summaries.push(summarizePhase(name, events));
    await expectScreenRendered(this.page, name, screen);
    const { served } = screen;
    if (served && !DUMP_SCREENS) {
      const ok = answered.some(r => served.test(r.url) && r.status >= 200 && r.status < 300);
      expect(ok, `${name}: no successful ${served} read inside the window`).toBe(true);
    }
  }
}

/**
 * MYK9-3607: reads of the show's entries that start at the epoch, which is every entry again.
 * A new device makes them once; its next start must not. The first window is the control that
 * proves the match still finds them.
 */
function expectEveryEntryReadOnce(meter: Meter, cold: string, returning: string) {
  if (REPORT_ONLY) return;
  const fromTheEpoch = (window: string) =>
    meter.events.filter(event => {
      const url = decodeURIComponent(event.url);
      return (
        event.phase === window &&
        event.method === 'GET' &&
        url.includes('/view_authenticated_entry_results_replication?') &&
        url.includes(`show_id=eq.${SHOW_ID}`) &&
        url.includes('updated_at=gt.1970')
      );
    }).length;
  expect(fromTheEpoch(cold), `${cold}: downloads every entry of the show`).toBeGreaterThan(0);
  expect(fromTheEpoch(returning), `${returning}: downloads every entry again`).toBe(0);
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
  const dashboard: Screen = { path: /\/secretary\/dashboard/, text: /Managing [1-9]\d* shows/ };
  const meter = await Meter.attach(context, page, {
    'secretary-cold-first-minute': dashboard,
    'secretary-returning-reload': dashboard,
    'secretary-steady-idle-60s': dashboard,
    'secretary-open-show': {
      path: new RegExp(`/shows/${SHOW_ID}(?:\\?|$)`),
      // The Entry Forms tab no longer carries a count (MYK9-3247); the show map's summary line
      // ("N trials · M classes · K entries") needs the synced entries.
      text: /[1-9]\d*\s+entries/,
    },
    'secretary-messages': {
      path: new RegExp(`/secretary/messages.*${SHOW_ID}`),
      text: /Inbox/,
      served: new RegExp(`show_message_threads.*${SHOW_ID}`),
    },
    'secretary-reconnect-after-5s-offline': {
      path: new RegExp(`/secretary/messages.*${SHOW_ID}`),
      text: /Inbox/,
      served: new RegExp(`show_message_threads.*${SHOW_ID}`),
    },
  });
  await meter.window(
    'secretary-cold-first-minute',
    () => signInAsSecretary(page, '/secretary/dashboard', { reuseSession: false }),
    { untilMs: 60 * SECOND }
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
  expectEveryEntryReadOnce(meter, 'secretary-cold-first-minute', 'secretary-returning-reload');
  await conclude(meter);
});

test('judge: ringside class list and scoring sheet', async ({ page, context }) => {
  test.setTimeout(240_000);
  const classPath = new RegExp(`/at-show/${SHOW_ID}/class/${JUDGE_CLASS_ID}`);
  const meter = await Meter.attach(context, page, {
    'judge-cold-class-list-first-minute': {
      path: new RegExp(`/at-show/${SHOW_ID}(?:\\?|$)`),
      text: /Your ring\s*[1-9][\s\S]*of [1-9]\d* scored/,
    },
    'judge-open-class': { path: classPath, text: /Container Novice A[\s\S]*Completed\s*[1-9]/ },
    'judge-steady-idle-60s': {
      path: classPath,
      text: /Container Novice A[\s\S]*Completed\s*[1-9]/,
    },
  });
  await meter.window(
    'judge-cold-class-list-first-minute',
    () => signInAsJudge(page, `/at-show/${SHOW_ID}`, { reuseSession: false }),
    { untilMs: 60 * SECOND }
  );
  await meter.window(
    'judge-open-class',
    () =>
      page.goto(`/at-show/${SHOW_ID}/class/${JUDGE_CLASS_ID}`, { waitUntil: 'domcontentloaded' }),
    15 * SECOND
  );
  await meter.window('judge-steady-idle-60s', () => page.waitForTimeout(60 * SECOND));
  await conclude(meter);
});

test('exhibitor: My Entries, run schedule, wizard, idle', async ({ page, context }) => {
  test.setTimeout(300_000);
  const todayShowId = await findShowDayShowId();
  const entries: Screen = { path: /\/exhibitor\/entries/, text: /Open Ringside/i };
  const wizardPath = new RegExp(`/shows/${SHOW_ID}/register`);
  const meter = await Meter.attach(context, page, {
    'exhibitor-cold-my-entries-first-minute': entries,
    'exhibitor-returning-reload': entries,
    'exhibitor-run-schedule': {
      path: new RegExp(`/at-show/${todayShowId}(?:\\?|$)`),
      text: /Your dogs today[\s\S]*Willow/,
    },
    'exhibitor-show-messages': {
      path: new RegExp(`/messages/${SHOW_ID}`),
      text: /Message the show secretary/,
      served: new RegExp(`show_message_threads.*${SHOW_ID}`),
    },
    'exhibitor-registration-wizard': {
      path: wizardPath,
      text: /Choose dogs to enter[\s\S]*[1-9]\d* of [1-9]\d* dogs shown/,
    },
    'exhibitor-steady-idle-60s': {
      path: wizardPath,
      text: /Choose dogs to enter[\s\S]*[1-9]\d* of [1-9]\d* dogs shown/,
    },
  });
  await meter.window(
    'exhibitor-cold-my-entries-first-minute',
    () => signInAsExhibitor(page, '/exhibitor/entries', { reuseSession: false }),
    { untilMs: 60 * SECOND }
  );
  await meter.window('exhibitor-returning-reload', () => page.reload(), 30 * SECOND);
  await meter.window(
    'exhibitor-run-schedule',
    () => page.goto(`/at-show/${todayShowId}`, { waitUntil: 'domcontentloaded' }),
    15 * SECOND
  );
  await meter.window(
    'exhibitor-show-messages',
    () => page.goto(`/messages/${SHOW_ID}`, { waitUntil: 'domcontentloaded' }),
    15 * SECOND
  );
  await meter.window(
    'exhibitor-registration-wizard',
    () => page.goto(`/shows/${SHOW_ID}/register`, { waitUntil: 'domcontentloaded' }),
    20 * SECOND
  );
  await meter.window('exhibitor-steady-idle-60s', () => page.waitForTimeout(60 * SECOND));
  expectEveryEntryReadOnce(
    meter,
    'exhibitor-cold-my-entries-first-minute',
    'exhibitor-returning-reload'
  );
  await conclude(meter);
});
