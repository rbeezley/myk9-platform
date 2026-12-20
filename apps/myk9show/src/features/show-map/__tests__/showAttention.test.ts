import { describe, expect, it } from 'vitest';

import { attentionClassNames, buildShowAttention } from '../showAttention';
import { waitingSourcesUnread } from '../showDeskWaitingSignals';
import type { SecretaryCockpitAttention } from '../cockpit/secretaryCockpitTypes';

function item(id: string, kind: SecretaryCockpitAttention['kind']): SecretaryCockpitAttention {
  return { id, kind, label: id, reason: id, destination: null };
}

const base = {
  showId: 'show-1',
  cockpitItems: [item('judge', 'blocker'), item('review', 'preparation')],
  cockpitUnread: false,
  incidentReportableCount: 0,
  tasksOpenCount: 0,
};

describe('buildShowAttention (MYK9-3254)', () => {
  it('counts rows, one per thing to open, and says the plain number when all were read', () => {
    // Two cockpit items, one incidents row (two reports), one tasks row: the tab's count is the
    // number of rows it lists, so the badge and the list cannot disagree.
    const result = buildShowAttention({ ...base, incidentReportableCount: 2, tasksOpenCount: 1 });
    expect(result.count).toBe(4);
    expect(result.countLabel).toBe('4');
    expect(result.incomplete).toBe(false);
    expect(result.urgentIncidents).toBe(2);
  });

  it('counts the publish rows too, and makes the count a floor while that check is unread (MYK9-3285)', () => {
    const known = buildShowAttention({ ...base, publishCount: 3 });
    expect(known.count).toBe(5);
    expect(known.countLabel).toBe('5');
    // The publish rows are listed in their own groups, not among the items.
    expect(known.items).toHaveLength(2);
    const unread = buildShowAttention({ ...base, publishCount: 2, publishUnread: true });
    expect(unread.countLabel).toBe('4+');
    expect(unread.incomplete).toBe(true);
  });

  it('lists incidents first, then blockers, then the rest', () => {
    const result = buildShowAttention({ ...base, incidentReportableCount: 1, tasksOpenCount: 1 });
    expect(result.items.map(entry => entry.id)).toEqual([
      'incidents-follow-up',
      'judge',
      'review',
      'tasks-open',
    ]);
    expect(result.blockerCount).toBe(2);
  });

  it('links incidents and tasks to their Show Desk tool panels', () => {
    const result = buildShowAttention({ ...base, incidentReportableCount: 1, tasksOpenCount: 3 });
    const hrefs = Object.fromEntries(
      result.items.map(entry => [
        entry.id,
        entry.destination?.kind === 'href' ? entry.destination.href : null,
      ])
    );
    expect(hrefs['incidents-follow-up']).toBe('/shows/show-1?tool=incident-log');
    expect(hrefs['tasks-open']).toBe('/shows/show-1?tool=tasks-notes');
  });

  it('shows "3+" when some sources could not be read but something is known', () => {
    const result = buildShowAttention({
      ...base,
      cockpitItems: [item('a', 'blocker'), item('b', 'blocker'), item('c', 'preparation')],
      tasksOpenCount: null,
    });
    expect(result.count).toBe(3);
    expect(result.incomplete).toBe(true);
    expect(result.countLabel).toBe('3+');
  });

  it('shows "?" and never a calm 0 when nothing reliable is known', () => {
    const result = buildShowAttention({
      ...base,
      cockpitItems: [],
      incidentReportableCount: null,
      tasksOpenCount: null,
    });
    expect(result.count).toBe(0);
    expect(result.countLabel).toBe('?');
  });

  it('ignores cockpit items it could not trust and still counts incidents', () => {
    const result = buildShowAttention({ ...base, cockpitUnread: true, incidentReportableCount: 1 });
    expect(result.items.map(entry => entry.id)).toEqual(['incidents-follow-up']);
    expect(result.countLabel).toBe('1+');
  });

  it('reads 0 when everything was read and nothing waits', () => {
    const result = buildShowAttention({ ...base, cockpitItems: [] });
    expect(result.countLabel).toBe('0');
    expect(result.urgentIncidents).toBe(0);
  });

  it('keeps known items but never reads clear when a waiting source was not read', () => {
    const none = buildShowAttention({ ...base, cockpitItems: [], cockpitPartial: true });
    expect(none.countLabel).toBe('?');
    expect(none.incomplete).toBe(true);
    const some = buildShowAttention({ ...base, cockpitPartial: true });
    expect(some.countLabel).toBe('2+');
    expect(some.items).toHaveLength(2);
  });
});

describe('attentionClassNames (MYK9-3254)', () => {
  const classes = [
    { id: 'a1', trialId: 't1' },
    { id: 'a2', trialId: 't2' },
    { id: 'b1', trialId: 't1' },
  ];
  const labelOf = (cls: { id: string }) =>
    cls.id === 'b1' ? 'Exterior Novice' : 'Interior Novice';
  const trials = new Map([
    ['t1', 'Saturday trial'],
    ['t2', 'Sunday trial'],
  ]);

  it('puts the trial in front of a class name that repeats across trials', () => {
    const names = attentionClassNames(classes, labelOf, trials);
    expect(names.get('a1')).toBe('Saturday trial · Interior Novice');
    expect(names.get('a2')).toBe('Sunday trial · Interior Novice');
  });

  it('leaves a name that appears once as it is', () => {
    expect(attentionClassNames(classes, labelOf, trials).get('b1')).toBe('Exterior Novice');
  });
});

describe('waitingSourcesUnread (MYK9-3254)', () => {
  const refunds = { count: 0, payoutDate: null };
  const read = { count: 0, runOut: [], openSpots: [], incomplete: false };

  it('is false when every source was read', () => {
    expect(waitingSourcesUnread({ heldEntries: 0, waitlist: read, refundsToDecide: refunds })).toBe(
      false
    );
  });

  it('is true when the waitlist could not say whether a spot is open', () => {
    expect(
      waitingSourcesUnread({
        heldEntries: 0,
        waitlist: { ...read, incomplete: true },
        refundsToDecide: refunds,
      })
    ).toBe(true);
  });
});

describe('buildShowAttention independent items', () => {
  it('keeps waitlist and refund items when the schedule or entries could not be read', () => {
    const waitlist = {
      id: 'waitlist-offer',
      kind: 'administrative' as const,
      label: 'A waitlist spot is open',
      reason: 'A waitlist spot is open',
      destination: { kind: 'href' as const, href: '/shows/s/attention' },
    };
    const result = buildShowAttention({
      showId: 's',
      cockpitItems: [],
      cockpitUnread: true,
      independentItems: [waitlist],
      incidentReportableCount: 0,
      tasksOpenCount: 0,
    });
    expect(result.items.map(item => item.id)).toEqual(['waitlist-offer']);
    expect(result.countLabel).toBe('1+');
  });
});
