import { expect, test, type Locator, type Page } from '@playwright/test';
import { getCheckInDeskHref } from '../../../components/entries/management/checkInDesk/checkInDeskRoutes';
import { getIsolatedAdminClient, isIsolatedTarget } from '../helpers/isolatedFixtures';
import { keepBrowserStorage } from '../helpers/keptBrowserStorage';
import { installSharedStagingWriteGuard } from '../helpers/sharedStagingWriteGuard';
import { signInAsSecretary, TEST_USERS } from '../helpers/testUsers';
import { LIVE_SECRETARY_SHOW_ID } from '../uat/shared/seededShows';

/**
 * MYK9-3121: the three 375px collisions MYK9-3104 fixed, checked by rendered geometry. A
 * sideways-scroll check passes while two controls sit on top of each other.
 *
 * Every subject must pass `isPainted` before it is measured: a hidden, transparent or
 * screen-reader-only element overlaps nothing and would pass. That is the one definition used here.
 *
 * The count badge on the show tabs is now Needs Attention's: Entry Forms lost its own count in
 * MYK9-3247.
 *
 * Isolated stack only: it adds one unread message so the bell has a badge, and removes it again.
 */

const PHONE = { width: 375, height: 812 };
const RUN = `MYK9-3121 ${Date.now()}`;

test.skip(!isIsolatedTarget(), 'writes a message row; isolated stack only');
test.describe.configure({ mode: 'serial' });
test.setTimeout(120_000);

let createdThreadId: string | null = null;

declare global {
  interface Window {
    isPainted: (el: Element) => boolean;
  }
}

/** Runs in the page. Shown, not transparent, and bigger than the 1px of an sr-only element. */
function installIsPainted() {
  window.isPainted = el => {
    const box = el.getBoundingClientRect();
    return (
      el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      box.width > 1 &&
      box.height > 1
    );
  };
}

async function expectPainted(locator: Locator, what: string) {
  await expect(locator, `${what} is there`).toBeAttached({ timeout: 60_000 });
  await expect
    .poll(() => locator.evaluate(el => window.isPainted(el)), { message: `${what} is painted` })
    .toBe(true);
}

async function authUserId(email: string): Promise<string> {
  const { data, error } = await getIsolatedAdminClient().auth.admin.listUsers({ perPage: 200 });
  if (error) throw new Error(`Could not list users: ${error.message}`);
  const found = data.users.find(u => u.email?.toLowerCase() === email.toLowerCase());
  if (!found) throw new Error(`No auth user for ${email}`);
  return found.id;
}

test.beforeAll(async () => {
  const admin = getIsolatedAdminClient();
  const sender = await authUserId(TEST_USERS.EXHIBITOR.email);
  const existing = await admin
    .from('show_message_threads')
    .select('id')
    .eq('show_id', LIVE_SECRETARY_SHOW_ID)
    .eq('participant_id', sender)
    .maybeSingle();
  if (existing.error) throw new Error(`Thread read: ${existing.error.message}`);
  let threadId = existing.data?.id as string | undefined;
  if (!threadId) {
    const created = await admin
      .from('show_message_threads')
      .insert({ show_id: LIVE_SECRETARY_SHOW_ID, participant_id: sender })
      .select('id')
      .single();
    if (created.error) throw new Error(`Thread insert: ${created.error.message}`);
    threadId = created.data.id as string;
    createdThreadId = threadId;
  }
  const message = await admin.from('show_messages').insert({
    show_id: LIVE_SECRETARY_SHOW_ID,
    thread_id: threadId,
    sender_id: sender,
    body: RUN,
  });
  if (message.error) throw new Error(`Message insert: ${message.error.message}`);
});

test.afterAll(async () => {
  if (!isIsolatedTarget()) return;
  const admin = getIsolatedAdminClient();
  const removed = await admin.from('show_messages').delete().eq('body', RUN);
  if (removed.error) throw new Error(`Message delete: ${removed.error.message}`);
  if (createdThreadId) {
    const thread = await admin.from('show_message_threads').delete().eq('id', createdThreadId);
    if (thread.error) throw new Error(`Thread delete: ${thread.error.message}`);
  }
});

async function openAt375(page: Page, path: string) {
  await installSharedStagingWriteGuard(page);
  await keepBrowserStorage(page);
  await page.setViewportSize(PHONE);
  await page.addInitScript(installIsPainted);
  await signInAsSecretary(page, path);
  await page.goto(path);
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function boxOf(locator: Locator, what: string): Promise<Box> {
  const box = await locator.boundingBox();
  expect(box, `${what} is drawn`).not.toBeNull();
  expect(box!.width, `${what} has a width`).toBeGreaterThan(0);
  return box!;
}

/** True when the two rectangles share any area (half a pixel of rounding allowed). */
function intersects(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width - 0.5 &&
    b.x < a.x + a.width - 0.5 &&
    a.y < b.y + b.height - 0.5 &&
    b.y < a.y + a.height - 0.5
  );
}

async function expectShowToolsClearOfBell(page: Page) {
  const nav = page.locator('nav');
  const tools = nav.getByTestId('header-actions-trigger');
  await expect(tools).toContainText('Show tools', { timeout: 60_000 });
  // The label itself, not the sr-only copy of the same words.
  const label = tools.locator('span[aria-hidden="true"]', { hasText: /^Show tools$/ });
  await expectPainted(label, 'the Show tools label');
  const bell = nav.getByRole('button', { name: /^Message Center \d+\+? unread$/ });
  await expectPainted(bell.locator('svg'), 'the bell');
  const badge = bell.locator('span');
  await expect(badge).toHaveText(/^\d+\+?$/);
  await expectPainted(badge, 'the unread badge');

  // Polled: the header reflows for a moment after its roles and counts arrive.
  await expect(async () => {
    // The button, or anything it draws past its own edge (a corner count).
    const toolsBox = await tools.evaluate(el => {
      const boxes = [el, ...el.querySelectorAll('*')]
        .map(part => part.getBoundingClientRect())
        .filter(box => box.width > 1 && box.height > 1);
      const x = Math.min(...boxes.map(b => b.left));
      const y = Math.min(...boxes.map(b => b.top));
      return {
        x,
        y,
        width: Math.max(...boxes.map(b => b.right)) - x,
        height: Math.max(...boxes.map(b => b.bottom)) - y,
      };
    });
    const bellBox = await boxOf(bell, 'the bell');
    const badgeBox = await boxOf(badge, 'the unread badge');
    expect(intersects(toolsBox, bellBox), 'Show tools overlaps the bell').toBe(false);
    expect(intersects(toolsBox, badgeBox), 'Show tools overlaps the unread badge').toBe(false);
  }).toPass({ timeout: 15_000 });
}

test('375x812: Show tools clears the bell, and the tab count clears the tab labels', async ({
  page,
}) => {
  await openAt375(page, `/shows/${LIVE_SECRETARY_SHOW_ID}`);
  await expectShowToolsClearOfBell(page);

  const attention = page.getByRole('tab', { name: /^Needs Attention/ });
  // The seeded show has things to do, so the count is there to collide.
  await expect(attention).toHaveAccessibleName(/\d/, { timeout: 60_000 });
  await expect(page.getByRole('tab', { name: /^Entry Forms/ })).toHaveAccessibleName('Entry Forms');

  await expect(async () => {
    const overlaps = await page.getByRole('tablist').evaluate(list => {
      // The drawn words, not the label's box: a full-width box says nothing about where text is.
      const drawn = (el: Element) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return [...range.getClientRects()];
      };
      const leaves = [...list.querySelectorAll('[role="tab"] span')].filter(
        el => el.children.length === 0 && window.isPainted(el)
      );
      const labels = leaves.filter(el => /^[A-Za-z]/.test(el.textContent?.trim() ?? ''));
      const counts = [...list.querySelectorAll('[role="tab"] *')].filter(
        el => /^\d+\+?$/.test(el.textContent?.trim() ?? '') && window.isPainted(el)
      );
      if (labels.length < 6) return ['tab labels not found'];
      if (counts.length === 0) return ['no tab count found'];
      return counts.flatMap(count => {
        const c = count.getBoundingClientRect();
        return labels.flatMap(label =>
          drawn(label).some(
            t =>
              c.left < t.right - 0.5 &&
              t.left < c.right - 0.5 &&
              c.top < t.bottom - 0.5 &&
              t.top < c.bottom - 0.5
          )
            ? [`count ${count.textContent} covers "${label.textContent}"`]
            : []
        );
      });
    });
    expect(overlaps).toEqual([]);
  }).toPass({ timeout: 15_000 });
});

test('375x812: the Check-in desk shows every dog name whole', async ({ page }) => {
  await openAt375(page, getCheckInDeskHref({ showId: LIVE_SECRETARY_SHOW_ID }));
  await expectShowToolsClearOfBell(page);

  const exhibitors = page.getByRole('list', { name: 'Exhibitors' }).getByRole('button');
  await exhibitors.first().click({ timeout: 60_000 });

  // One card per dog, labelled with the dog's name, which is the card's only paragraph heading it.
  const cards = page.getByRole('article');
  await expect(cards.first()).toBeVisible({ timeout: 60_000 });

  const names = await cards.evaluateAll(list =>
    list.map(card => {
      const name = card.getAttribute('aria-label') ?? '';
      const el = [...card.querySelectorAll('p')].find(p => p.textContent === name);
      const problems: string[] = [];
      if (!el) return { name, problems: ['the name is not on the card'] };
      if (!window.isPainted(el)) return { name, problems: ['the name is not painted'] };
      if (el.scrollWidth > el.clientWidth) problems.push('clipped sideways');
      if (el.scrollHeight > el.clientHeight) problems.push('clipped top or bottom');
      // A squeezed column breaks words apart ("Wil/low"), which clips nothing but is unreadable.
      const text = el.firstChild;
      if (text?.nodeType === Node.TEXT_NODE) {
        for (const word of (text.textContent ?? '').matchAll(/\S+/g)) {
          const range = document.createRange();
          range.setStart(text, word.index ?? 0);
          range.setEnd(text, (word.index ?? 0) + word[0].length);
          const lines = new Set([...range.getClientRects()].map(r => Math.round(r.top)));
          if (lines.size > 1) problems.push(`"${word[0]}" breaks mid-word`);
        }
      }
      const box = el.getBoundingClientRect();
      for (const button of card.querySelectorAll('button')) {
        const other = button.getBoundingClientRect();
        if (
          box.left < other.right - 0.5 &&
          other.left < box.right - 0.5 &&
          box.top < other.bottom - 0.5 &&
          other.top < box.bottom - 0.5
        ) {
          problems.push('covered by a button');
        }
      }
      if (box.left < 0 || box.right > window.innerWidth) problems.push('off the screen');
      return { name, problems };
    })
  );
  expect(names.length).toBeGreaterThan(0);
  expect(names.filter(n => n.problems.length > 0)).toEqual([]);
});
