import { describe, expect, it } from 'vitest';

import type { ResultsClassPhase } from '@/features/results-tab/resultsNextAction';

import { buildFinishList } from '../finishList';
import { PHASE_WORK } from '../unfinishedClasses';
import { calculateWhatIsLeft } from '../whatIsLeft';

const phases = Object.keys(PHASE_WORK) as ResultsClassPhase[];
/** Every dog is in, so only the phase can say there is still work. */
const listFor = (phase: ResultsClassPhase) =>
  buildFinishList(
    'show-1',
    calculateWhatIsLeft({
      classes: [{ id: 'c1', trialId: 't1', expectedCount: 4, scoredCount: 4, phase }],
      trials: [{ id: 't1', registryId: 'AKC' }],
      entries: [],
      incidents: { reportableCount: 0, urgentCount: 0 },
      submissions: [],
    })
  );

describe('a class with work left never drops off the Finish list (MYK9-3591)', () => {
  it.each(phases.filter(phase => PHASE_WORK[phase] === 'unfinished'))(
    '%s is listed as work',
    phase => {
      expect(listFor(phase).find(item => item.key === 'unfinished')).toMatchObject({
        state: 'open',
        label: '1 class needs scores checked or finished',
      });
    }
  );

  it.each(phases.filter(phase => PHASE_WORK[phase] !== 'unfinished'))(
    '%s adds no line of its own',
    phase => {
      expect(listFor(phase).find(item => item.key === 'unfinished')).toBeUndefined();
    }
  );
});

describe('where the unfinished line sits (MYK9-3591)', () => {
  it('comes before sending the results', () => {
    const keys = listFor('needs-checking').map(item => item.key);

    expect(keys.indexOf('unfinished')).toBeLessThan(keys.indexOf('akc-results-file'));
  });
});

describe('unread submission records (MYK9-3591)', () => {
  it('say they were not checked, never that the results still need sending', () => {
    const line = buildFinishList(
      'show-1',
      calculateWhatIsLeft({
        classes: [],
        trials: [{ id: 't1', registryId: 'AKC' }],
        entries: [],
        incidents: { reportableCount: 0, urgentCount: 0 },
        submissions: null,
      })
    ).find(item => item.key === 'akc-results-file');

    expect(line).toMatchObject({
      state: 'unknown',
      label: 'Results to AKC: submission records not checked',
    });
  });
});

describe('posting on an earlier show day (MYK9-3591)', () => {
  const unposted = (id: string, phase: ResultsClassPhase, scored: number) => ({
    id,
    trialId: 't1',
    expectedCount: 4,
    scoredCount: scored,
    releasedAt: null,
    phase,
  });
  const post = (classes: ReturnType<typeof unposted>[]) =>
    buildFinishList(
      'show-1',
      calculateWhatIsLeft({
        classes,
        trials: [{ id: 't1', registryId: 'AKC' }],
        entries: [],
        incidents: { reportableCount: 0, urgentCount: 0 },
        submissions: [],
      }),
      { judgingAhead: true }
    ).find(item => item.key === 'unreleased');

  it('can be done for a scored, unchecked class, and lands on that class', () => {
    const line = post([
      unposted('waiting', 'not-started', 0),
      unposted('scored', 'needs-checking', 4),
    ]);

    expect(line?.notYet).toBeUndefined();
    expect(line?.href).toContain('scored');
    expect(line?.href?.indexOf('scored')).toBeLessThan(line!.href!.indexOf('waiting'));
  });

  it('is not offered for a corrected class that was already posted', () => {
    const corrected = {
      ...unposted('corrected', 'needs-checking', 4),
      releasedAt: '2026-12-25T00:00:00Z' as unknown as null,
    };

    expect(post([corrected, unposted('waiting', 'not-started', 0)])?.notYet).toBe(true);
  });

  it('is not offered for a class Show Desk would refuse to post', () => {
    const open = { ...unposted('not-complete', 'needs-checking', 4), postBlocked: true as const };

    expect(post([open, unposted('waiting', 'not-started', 0)])?.notYet).toBe(true);
  });

  it('is not offered while no class is scored', () => {
    expect(post([unposted('waiting', 'not-started', 0)])?.notYet).toBe(true);
  });
});

describe('unread print records (MYK9-3591)', () => {
  it('say print status is not known, never that classes still need printing', () => {
    const left = calculateWhatIsLeft({
      classes: [
        {
          id: 'c1',
          trialId: 't1',
          expectedCount: 4,
          scoredCount: 4,
          releasedAt: '2026-12-25T00:00:00Z',
          phase: 'released',
        },
      ],
      trials: [{ id: 't1', registryId: 'AKC' }],
      entries: [],
      incidents: { reportableCount: 0, urgentCount: 0 },
      submissions: [],
    });
    const line = buildFinishList('show-1', left, { printUnread: true }).find(
      item => item.key === 'to-print'
    );

    expect(line).toMatchObject({ state: 'unknown', label: 'Print status not known yet' });
  });
});
