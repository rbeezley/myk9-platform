import { expect } from '@playwright/test';
import type { ClipDefinition } from '../clipRecorder';
import { SHOW_DAY_LINES, type ShowDayKey } from './showDay.narration';

const DEMO_SHOWS = `SELECT id FROM public.shows
  WHERE id >= 'dededede-0000-0000-0836-000000000000' AND id < 'dededede-0000-0000-0837-000000000000'
  ORDER BY id DESC LIMIT 1`;

/**
 * Clip 3: check two dogs in, score them, read the placements. It runs on the club demo show
 * (seed-demo.sql section 20), whose ids carry the seed day: dededede-0000-0000-0836-<YYYYMMDD>0010,
 * and its Exterior Excellent class dec1a55e-0000-0000-0836-<YYYYMMDD>0033.
 */
export const showDayClip: ClipDefinition<ShowDayKey> = {
  name: 'clip3-show-day',
  lines: SHOW_DAY_LINES,
  setup(db) {
    const showId = db.scalar(DEMO_SHOWS);
    const day = /^dededede-0000-0000-0836-(\d{8})0010$/.exec(showId)?.[1];
    if (!day) throw new Error('No club demo show found: reseed with supabase/seed-demo.sql');
    const classId = `dec1a55e-0000-0000-0836-${day}0033`;
    db.runSql('showDay.sql', { class_id: classId });
    return {
      startPath: `/shows/${showId}`,
      params: { classId },
    };
  },
  async ready(page) {
    await page.getByRole('button', { name: 'Exterior Excellent', exact: true }).waitFor({
      timeout: 60000,
    });
  },
  async run(c, { classId }) {
    const p = c.page;
    const checkedIn = (dog: string) =>
      c.db.scalar(
        `SELECT e.check_in_status FROM public.entries e JOIN public.dogs d ON d.id = e.dog_id
         WHERE e.class_id = '${classId}' AND d.name = '${dog}'`
      );
    // Each dog's saved result, time and place, as the clip's caption reads them out.
    const scored = () =>
      c.db.scalar(
        `SELECT string_agg(armband || ':' || result_status || ':' || search_time_seconds || ':' || final_placement, ',' ORDER BY armband)
           FROM public.entries WHERE class_id = '${classId}' AND is_scored`
      );
    await c.pause(1200);
    await c.caption('intro');
    await c.pause(2800);
    await c.click(p.getByRole('button', { name: 'Exterior Excellent', exact: true }));
    await c.pause(1200);
    await c.caption('checkIn');
    await c.click(p.getByRole('button', { name: /Change check-in for Bear/ }));
    await c.pause(800);
    await c.click(p.getByRole('button', { name: /Checked-in/ }));
    await c.pause(900);
    await c.click(p.getByRole('button', { name: /Change check-in for Rusty/ }));
    await c.pause(600);
    await c.click(p.getByRole('button', { name: /Checked-in/ }));
    await c.pause(1800);
    await expect.poll(() => checkedIn('Bear')).toBe('checked-in');
    await expect.poll(() => checkedIn('Rusty')).toBe('checked-in');
    await c.caption('openScoring');
    await c.click(p.locator('[aria-label^="Actions for Exterior Excellent"]'));
    await c.click(p.getByRole('menuitem', { name: 'Score this class' }), 2500);
    await c.caption('score');
    await c.click(p.getByRole('button', { name: /^304/ }));
    await c.click(p.getByLabel('Q', { exact: true }));
    await c.caption('time');
    await c.type(p.getByLabel('Search Time'), '4231', 900);
    await c.click(p.getByRole('button', { name: 'Save & Next', exact: true }), 1200);
    await c.caption('nextDog');
    await c.click(p.getByLabel('Q', { exact: true }));
    await c.type(p.getByLabel('Search Time'), '5107', 900);
    await c.click(p.getByRole('button', { name: 'Save', exact: true }), 1500);
    await expect.poll(scored).toBe('304:qualified:42.31:1,306:qualified:51.07:2');
    await c.caption('back');
    await c.click(p.getByRole('button', { name: /Back to show/ }), 3000);
    await c.caption('placements');
    await c.moveTo(p.getByRole('button', { name: /Post and print results/ }));
    await c.pause(4500);
    await c.caption('finish');
    await c.click(p.getByRole('tab', { name: /Finish/ }), 5000);
    await expect(p.getByRole('tab', { name: /Finish/ })).toHaveAttribute('aria-selected', 'true');
  },
};
