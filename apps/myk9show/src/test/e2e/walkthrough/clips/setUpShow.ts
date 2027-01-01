import { expect } from '@playwright/test';
import type { ClipDefinition } from '../clipRecorder';
import { daysFromToday, pickDay } from './pickDay';
import { SET_UP_SHOW_LINES, type SetUpShowKey } from './setUpShow.narration';

const SHOW_NAME = 'Prairie Winds Scent Work Trial';

/** Clip 1: the Add Show wizard, seven steps, ending at the Needs Attention tab's publish checklist. */
export const setUpShowClip: ClipDefinition<SetUpShowKey> = {
  name: 'clip1-set-up-show',
  lines: SET_UP_SHOW_LINES,
  setup(db) {
    db.runSql('setUpShow.sql');
    return { startPath: '/secretary/create-show/wizard' };
  },
  async ready(page) {
    await page.getByRole('button', { name: 'Start with a blank show' }).click({ timeout: 60000 });
    await page.getByLabel(/Show Name/i).waitFor({ timeout: 60000 });
  },
  async run(c) {
    const p = c.page;
    const dialog = p.locator('[role=dialog]');
    await c.pause(1200);
    await c.caption('intro');
    await c.pause(4500);
    await c.caption('name');
    await c.type(p.getByLabel(/Show Name/i), SHOW_NAME, 700);
    await c.caption('venue');
    await c.type(p.getByLabel(/Location/i), '4200 Fairgrounds Road, Topeka, KS 66605', 800);
    await c.click(p.locator('.leaflet-container'), 1200);
    await c.caption('dates');
    // Dates run from the run date, so the clip keeps working as the calendar moves on.
    await c.click(p.getByRole('button', { name: /Show Dates/i }), 900);
    // A one-day show: the wizard adds its Trial 1 by itself (MYK9-3046).
    await pickDay(c, dialog, daysFromToday(43), 500);
    await c.click(dialog.getByRole('button', { name: 'Done' }), 800);
    await c.click(p.getByRole('button', { name: /^Next/ }), 1500);
    await c.caption('entries');
    await c.click(p.getByRole('button', { name: /Entry Period/i }), 900);
    await pickDay(c, dialog, daysFromToday(3), 500);
    await pickDay(c, dialog, daysFromToday(35), 600);
    await c.click(dialog.getByRole('button', { name: 'Done' }), 800);
    await c.type(p.getByLabel(/Pre-entry fee/i), '25', 400);
    await c.type(p.getByLabel(/Day-of-show fee/i), '30', 600);
    await c.click(p.getByRole('button', { name: /^Next/ }), 1500);
    await c.caption('people');
    await c.click(p.getByText('Select Trial Chair', { exact: true }), 900);
    await c.click(p.getByText('Dana Whitcomb'), 900);
    await c.click(p.getByText('Search and add judges', { exact: true }), 900);
    await c.click(p.getByText('Pat Donovan'), 900);
    await p.keyboard.press('Escape');
    await c.pause(600);
    await c.click(p.getByRole('button', { name: /^Next/ }), 1500);
    await c.caption('trials');
    await c.type(p.getByLabel(/Event number/i), '2027801', 400);
    await c.type(p.getByLabel(/^Start Time/), '08:30 AM', 700);
    await c.click(p.getByRole('button', { name: /^Next/ }), 1800);
    await c.caption('classes');
    await c.click(p.getByText('Select All Container', { exact: true }), 900);
    await c.click(p.getByText('Select All Interior', { exact: true }), 900);
    await c.pause(1200);
    await c.click(p.getByRole('button', { name: /^Next/ }), 2000);
    await c.caption('limits');
    await c.pause(2500);
    await c.click(p.getByRole('button', { name: /^Next/ }), 1500);
    await c.caption('review');
    await c.pause(4000);
    await c.click(p.getByRole('button', { name: 'Add Show' }), 3500);
    // The wizard saved what it showed: the show with its one trial, and on that trial exactly
    // the Container and Interior classes (five levels each) that were ticked.
    await expect
      .poll(() =>
        c.db.scalar(
          `SELECT (SELECT count(*) FROM public.trials t WHERE t.show_id = s.id) || ':' ||
                  (SELECT count(*) FROM public.classes k JOIN public.trials t ON t.id = k.trial_id
                    WHERE t.show_id = s.id AND t.event_number = '2027801') || ':' ||
                  coalesce((SELECT string_agg(DISTINCT k.element, ',' ORDER BY k.element) FROM public.classes k
                    JOIN public.trials t ON t.id = k.trial_id WHERE t.show_id = s.id AND t.event_number = '2027801'), '')
             FROM public.shows s WHERE s.name = '${SHOW_NAME}'`
        )
      )
      .toBe('1:10:Container,Interior');
    await c.caption('created');
    await c.pause(2500);
    await c.click(p.getByRole('button', { name: /Review & Publish Show/ }), 4000);
    // The publish checklist lives on the Needs Attention tab (MYK9-3285), not on Show Desk.
    await c.click(p.getByRole('tab', { name: /^Needs Attention/ }), 1500);
    // Only the finished check names a blocker count; the checking and not-checked headings
    // carry none, so a slow or failed publish check cannot pass this clip.
    await expect(p.getByRole('heading', { name: /^Required to publish \(\d+\)$/ })).toBeVisible({
      timeout: 15_000,
    });
    await c.caption('publish');
    await c.pause(6000);
  },
};
