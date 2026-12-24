import { describe, expect, it } from 'vitest';

import { buildShowAttention, DRAW_DUE_ITEM_ID } from '../showAttention';
import { buildDrawDue, type ShowDrawFacts } from '../showDrawDue';

const facts: ShowDrawFacts = {
  status: 'published',
  ended: true,
  drawCloseDate: '2026-12-22',
  drawCloseTime: null,
  entryOpenDate: null,
  entryOpenTime: null,
  entryCloseDate: '2027-01-30',
  entryCloseTime: null,
  heldOn: null,
  heldTime: null,
};
const now = new Date('2026-12-23T12:00:00-06:00');
const due = (change: Partial<ShowDrawFacts> = {}) =>
  buildDrawDue({ ...facts, ...change }, now, 'America/Chicago');

describe('buildDrawDue (MYK9-3423)', () => {
  it('asks for the draw once the draw period has ended', () => {
    expect(due()).toEqual({
      label: 'Run the random draw',
      reason:
        'The draw period ended Tue, Dec 22. Enter every mailed entry received by then first. Online entries are paused until the draw runs.',
    });
  });

  it('ignores a draw period end that falls before entries open, as the server does', () => {
    const built = due({
      drawCloseDate: '2026-11-01',
      entryOpenDate: '2026-11-15',
      entryCloseDate: '2026-12-22',
    });
    expect(built?.reason).toContain('The draw period ended Tue, Dec 22.');
    expect(built?.reason).not.toContain('Online entries are paused');
  });

  it('says nothing before the period ends or on a show exhibitors cannot enter', () => {
    expect(due({ ended: false })).toBeNull();
    expect(due({ status: 'draft' })).toBeNull();
  });

  it('asks her to prepare until the announced draw time, then to run it', () => {
    const announced = { heldOn: '2026-12-23', heldTime: '18:00:00' };
    expect(due(announced)?.label).toBe('Prepare for the random draw');
    expect(due(announced)?.reason).toContain('You announced the draw for Wed, Dec 23 at 6:00 PM.');
    expect(due({ heldOn: '2026-12-23', heldTime: '09:00:00' })?.label).toBe('Run the random draw');
  });

  it('does not call online entries paused when entries have closed', () => {
    const reason = due({ drawCloseDate: null, entryCloseDate: '2026-12-22' })?.reason;
    expect(reason).toContain('The draw period ended Tue, Dec 22.');
    expect(reason).not.toContain('paused');
  });
});

describe('the draw in the show attention count (MYK9-3423)', () => {
  const input = {
    showId: 'show-1',
    cockpitItems: [],
    cockpitUnread: false,
    incidentReportableCount: 0,
    tasksOpenCount: 0,
  };

  it('counts the draw and links to the draw card', () => {
    const attention = buildShowAttention({ ...input, drawDue: due() });
    expect(attention.countLabel).toBe('1');
    expect(attention.items[0]).toMatchObject({
      id: DRAW_DUE_ITEM_ID,
      destinationName: 'Random draw',
      destination: {
        kind: 'href',
        href: '/shows/show-1/entries?tab=exceptions&exception=waitlist',
      },
    });
  });

  it('does not call the list clear when a draw show could not be checked', () => {
    expect(buildShowAttention({ ...input, drawUnread: true }).countLabel).toBe('?');
  });
});
