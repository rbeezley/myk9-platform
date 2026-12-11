import type { ClipDefinition } from '../clipRecorder';
import { SET_UP_SHOW_LINES, type SetUpShowKey } from './setUpShow.narration';

/** Clip 1: the Add Show wizard, four steps, ending at the publish checklist. */
export const setUpShowClip: ClipDefinition<SetUpShowKey> = {
  name: 'clip1-set-up-show',
  lines: SET_UP_SHOW_LINES,
  setup(db) {
    db.runSql('setUpShow.sql');
    return { startPath: '/secretary/create-show/wizard' };
  },
  async ready(page) {
    await page.getByLabel(/Show Name/i).waitFor({ timeout: 60000 });
  },
  async run(c) {
    const p = c.page;
    const dialog = p.locator('[role=dialog]');
    await c.pause(1200);
    await c.caption('intro');
    await c.pause(4500);
    await c.caption('name');
    await c.type(p.getByLabel(/Show Name/i), 'Prairie Winds Scent Work Trial', 700);
    await c.caption('venue');
    await c.type(p.getByLabel(/Location/i), '4200 Fairgrounds Road, Topeka, KS 66605', 800);
    await c.click(p.locator('.leaflet-container'), 1200);
    await c.caption('dates');
    await c.click(p.getByRole('button', { name: /Show Dates/i }), 900);
    await c.click(dialog.getByRole('button', { name: /January 23rd, 2027/ }), 500);
    await c.click(dialog.getByRole('button', { name: /January 24th, 2027/ }), 600);
    await c.click(dialog.getByRole('button', { name: 'Done' }), 800);
    await c.click(p.getByRole('button', { name: /Entry Period/i }), 900);
    await c.click(dialog.getByRole('button', { name: /December 14th, 2026/ }), 500);
    await c.click(dialog.getByRole('button', { name: /January 15th, 2027/ }), 600);
    await c.click(dialog.getByRole('button', { name: 'Done' }), 800);
    await c.caption('fees');
    await c.type(p.getByLabel(/Pre-entry fee/i), '25', 400);
    await c.type(p.getByLabel(/Day-of-show fee/i), '30', 600);
    await c.caption('people');
    await c.click(p.getByText('Select Chair', { exact: true }), 900);
    await c.click(p.getByText('Dana Whitcomb'), 900);
    await c.click(p.getByText('Search and add judges', { exact: true }), 900);
    await c.click(p.getByText('Pat Donovan'), 900);
    await p.keyboard.press('Escape');
    await c.pause(600);
    await c.click(p.getByRole('button', { name: /^Next/ }), 1500);
    await c.caption('trials');
    await c.click(p.getByRole('button', { name: /Add First Trial/ }), 1200);
    await c.type(p.getByLabel(/Event number/i), '2027801', 400);
    await c.type(p.getByLabel(/^Start Time/), '08:30 AM', 700);
    await c.click(p.getByRole('button', { name: /^Next/ }), 1800);
    await c.caption('classes');
    await c.click(p.getByText('Select All Container', { exact: true }), 900);
    await c.click(p.getByText('Select All Interior', { exact: true }), 900);
    await c.pause(1200);
    await c.click(p.getByRole('button', { name: /^Next/ }), 2000);
    await c.caption('review');
    await c.pause(4000);
    await c.click(p.getByRole('button', { name: 'Add Show' }), 3500);
    await c.caption('created');
    await c.pause(2500);
    await c.click(p.getByRole('button', { name: /Review & Publish Show/ }), 4000);
    await c.caption('publish');
    await c.pause(6000);
  },
};
