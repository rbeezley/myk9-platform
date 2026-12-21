import { expect } from '@playwright/test';
import type { ClipDefinition } from '../clipRecorder';
import { APPROVE_ENTRIES_LINES, type ApproveEntriesKey } from './approveEntries.narration';

/** The Heartland demo show (seed-demo.sql): Casey Morgan's three entries wait for review. */
const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
/** Casey Morgan's form, enrollment ...0070, and its three entries. */
const FORM_ID = 'dededede-0000-0000-0000-000000000070';
const FORM_ENTRIES = `'dededede-0000-0000-0000-000000000053', 'dededede-0000-0000-0000-000000000054', 'dededede-0000-0000-0000-000000000057'`;
/**
 * True when every dog still waiting in Interior Advanced has a strictly later saved position than the dog with the next lower armband (a dog whose write failed shares a place and fails). The staging
 * reverses that order, so it holds only once the sort has written the new places.
 */
const WAITING_DOGS_RUN_IN_ARMBAND_ORDER = `SELECT coalesce(bool_and(w.run_order > w.prev), false)
  FROM (
    SELECT e.run_order, lag(e.run_order) OVER (ORDER BY e.armband::text::int) AS prev
    FROM public.entries e JOIN public.classes c ON c.id = e.class_id
    JOIN public.trials t ON t.id = c.trial_id
    WHERE t.show_id = '${SHOW_ID}' AND c.name = 'Interior Advanced'
      AND e.check_in_status IS DISTINCT FROM 'checked-in' AND e.armband::text ~ '^[0-9]+$'
  ) w WHERE w.prev IS NOT NULL`;

const WAITING_DOG_COUNT = `SELECT count(*)
  FROM public.entries e JOIN public.classes c ON c.id = e.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE t.show_id = '${SHOW_ID}' AND c.name = 'Interior Advanced'
    AND e.check_in_status IS DISTINCT FROM 'checked-in' AND e.armband::text ~ '^[0-9]+$'`;

/** Clip 2: accept a form's entries, record the desk payment, auto-sort a class's run order. */
export const approveEntriesClip: ClipDefinition<ApproveEntriesKey> = {
  name: 'clip2-entries-run-order',
  lines: APPROVE_ENTRIES_LINES,
  setup(db) {
    db.runSql('approveEntries.sql');
    return { startPath: `/shows/${SHOW_ID}` };
  },
  async ready(page) {
    // The tab has no count (MYK9-3247); the show map's "N entries" line appears once the forms
    // have synced, and a click before that is lost.
    await page
      .getByText(/[1-9]\d*\s+entries/)
      .first()
      .waitFor({ timeout: 60000 });
  },
  async run(c) {
    const p = c.page;
    await c.pause(1500);
    await c.caption('intro');
    await c.click(p.getByRole('tab', { name: /Entry Forms/ }), 2500);
    const form = p.getByText(/Ranger #101/).first();
    await form.waitFor({ timeout: 60000 });
    await c.caption('open');
    await c.click(form, 2500);
    await c.caption('accept');
    await c.click(p.getByRole('button', { name: /^Accept (this entry|these \d+)/ }), 3000);
    await expect
      .poll(() =>
        c.db.scalar(
          `SELECT count(*) FROM public.entries WHERE id IN (${FORM_ENTRIES}) AND entry_status = 'confirmed'`
        )
      )
      .toBe('3');
    await c.caption('payment');
    await c.click(p.getByRole('button', { name: 'Record cash payment' }), 1800);
    await c.click(p.getByRole('button', { name: 'Confirm', exact: true }), 3000);
    // The cash went into the form's ledger, and the entries read paid.
    await expect
      .poll(() =>
        c.db.scalar(
          `SELECT count(*) FROM public.show_payments WHERE enrollment_id = '${FORM_ID}' AND kind = 'payment' AND method = 'cash' AND amount = 90`
        )
      )
      .toBe('1');
    await expect
      .poll(() =>
        c.db.scalar(
          `SELECT count(*) FROM public.entries WHERE id IN (${FORM_ENTRIES}) AND payment_status = 'paid'`
        )
      )
      .toBe('3');
    await c.caption('runOrder');
    await c.click(p.getByRole('tab', { name: /Show Desk/ }), 3000);
    await c.click(p.getByRole('button', { name: 'Interior Advanced', exact: true }), 2000);
    if (c.mode === 'check') {
      // The staged order must need a sort, or a sort that writes nothing would pass.
      expect(Number(c.db.scalar(WAITING_DOG_COUNT))).toBeGreaterThanOrEqual(2);
      expect(c.db.scalar(WAITING_DOGS_RUN_IN_ARMBAND_ORDER)).toBe('f');
    }
    await c.caption('sortMenu');
    await c.click(p.locator('[aria-label^="Actions for Interior Advanced"]'), 900);
    const autoSort = p.getByRole('menuitem', { name: /Auto-sort run order/ });
    // A recording draws at random; a check sorts by armband, which has one right answer.
    const sort = p.getByRole('menuitem', { name: c.mode === 'record' ? 'Random' : /^Armband ↑/ });
    await c.click(autoSort, 1200);
    // The submenu opens on hover or click; when the pointer was too quick for either, the key does it.
    await sort
      .waitFor({ state: 'visible', timeout: 1500 })
      .catch(() => autoSort.press('ArrowRight'));
    await c.caption('sortChoice');
    if (c.mode === 'check') {
      // The recording draws Random: it must still be offered, and the staged order must need a sort.
      await expect(p.getByRole('menuitem', { name: 'Random' })).toBeEnabled();
    }
    await c.pause(2500);
    // A check clicks straight away: the recording's slow pointer can slip off a hover submenu.
    if (c.mode === 'check') await sort.click();
    else await c.click(sort, 1500);
    if (c.mode === 'check') {
      await expect
        .poll(() => c.db.scalar(WAITING_DOGS_RUN_IN_ARMBAND_ORDER), {
          timeout: 120_000,
          intervals: [2000],
        })
        .toBe('t');
    } else {
      await expect(p.getByText('Run order randomized').first()).toBeVisible();
    }
    await c.caption('done');
    await c.pause(4500);
  },
};
