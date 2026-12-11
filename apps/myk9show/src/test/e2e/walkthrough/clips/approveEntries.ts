import { expect } from '@playwright/test';
import type { ClipDefinition } from '../clipRecorder';
import { APPROVE_ENTRIES_LINES, type ApproveEntriesKey } from './approveEntries.narration';

/** The Heartland demo show (seed-demo.sql): Casey Morgan's three entries wait for review. */
const SHOW_ID = 'dededede-0000-0000-0000-000000000010';
/** Casey Morgan's form, enrollment ...0070, and its three entries. */
const FORM_ID = 'dededede-0000-0000-0000-000000000070';
const FORM_ENTRIES = `'dededede-0000-0000-0000-000000000053', 'dededede-0000-0000-0000-000000000054', 'dededede-0000-0000-0000-000000000057'`;
const INTERIOR_ADVANCED_ORDER = `SELECT string_agg(e.id::text, ',' ORDER BY e.class_id, e.run_order, e.id)
  FROM public.entries e JOIN public.classes c ON c.id = e.class_id
  JOIN public.trials t ON t.id = c.trial_id
  WHERE t.show_id = '${SHOW_ID}' AND c.name = 'Interior Advanced'`;

/** Clip 2: accept a form's entries, record the desk payment, auto-sort a class's run order. */
export const approveEntriesClip: ClipDefinition<ApproveEntriesKey> = {
  name: 'clip2-entries-run-order',
  lines: APPROVE_ENTRIES_LINES,
  setup(db) {
    // As found, before the clip stages and changes anything: Accept, the cash payment and the
    // sort write entries, the form, its payments and armbands.
    const found = [
      db.snapshot('entries', `show_id = '${SHOW_ID}'`),
      db.snapshot('enrollments', `id = '${FORM_ID}'`),
      db.snapshot('show_payments', `enrollment_id = '${FORM_ID}'`),
      db.snapshot('armbands', `show_id = '${SHOW_ID}'`),
    ];
    db.runSql('approveEntries.sql');
    return { startPath: `/shows/${SHOW_ID}`, restore: () => db.restore(...found) };
  },
  async ready(page) {
    // The tab's count appears once the forms have synced; a click before that is lost.
    await page.getByRole('tab', { name: /Entry Forms\s*\d+/ }).waitFor({ timeout: 60000 });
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
    await c.click(p.getByRole('button', { name: 'Accept', exact: true }), 3000);
    await expect
      .poll(() =>
        c.db.scalar(
          `SELECT count(*) FROM public.entries WHERE id IN (${FORM_ENTRIES}) AND entry_status = 'submitted'`
        )
      )
      .toBe('0');
    await c.caption('payment');
    await c.click(p.getByRole('button', { name: /^Cash/ }), 1800);
    await c.click(p.getByRole('button', { name: 'Confirm', exact: true }), 3000);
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
    await c.caption('sortMenu');
    await c.click(p.locator('[aria-label^="Actions for Interior Advanced"]'), 900);
    const autoSort = p.getByRole('menuitem', { name: /Auto-sort run order/ });
    const random = p.getByRole('menuitem', { name: 'Random' });
    await c.click(autoSort, 1200);
    // The submenu opens on hover or click; when the pointer was too quick for either, the key does it.
    await random
      .waitFor({ state: 'visible', timeout: 1500 })
      .catch(() => autoSort.press('ArrowRight'));
    const orderBefore = c.db.scalar(INTERIOR_ADVANCED_ORDER);
    await c.caption('sortChoice');
    await c.pause(2500);
    await c.click(random, 1500);
    await expect.poll(() => c.db.scalar(INTERIOR_ADVANCED_ORDER)).not.toBe(orderBefore);
    await c.caption('done');
    await c.pause(4500);
  },
};
