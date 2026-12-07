import { describe, expect, it } from 'vitest';
import {
  buildCloseoutReadiness,
  isShowClosedOut,
  selectCloseoutCascadeTargets,
} from '../showCloseOutShow';

describe('showCloseOutShow helpers', () => {
  it('builds plain-language concerns for unresolved closeout work', () => {
    const readiness = buildCloseoutReadiness({
      classes: [
        { id: 'class-1', status: 'in_progress', entryCount: 5, scoredCount: 3 },
        { id: 'class-2', status: 'completed', entryCount: 4, scoredCount: 4 },
      ],
      entries: [
        {
          id: 'entry-1',
          entry_fee: 35,
          entry_status: 'scratched',
          check_in_status: 'pulled',
          payment_status: 'paid',
          payment_method: 'online',
        },
      ],
      incidents: { reportableCount: 2, urgentCount: 1 },
      submissions: [],
    });

    expect(readiness).toMatchObject({
      hasConcerns: true,
      concerns: [
        '1 class still has unscored entries.',
        'No result submission has been recorded for this show.',
        '1 paid entry (1 pulled) needs refund review.',
        '2 reportable incidents are still in the incident log.',
      ],
    });
  });

  it('names classes whose only open work is entries never reviewed (#2712)', () => {
    // Every accepted dog scored, two entries still pending: not "unscored",
    // but not resolved either, so close-out must still say so.
    const readiness = buildCloseoutReadiness({
      classes: [
        { id: 'class-1', status: 'in_progress', entryCount: 3, scoredCount: 3 },
        { id: 'class-2', status: 'completed', entryCount: 2, scoredCount: 2 },
      ],
      entries: [{ entry_status: 'submitted' }, { entry_status: 'paid' }],
      incidents: { reportableCount: 0, urgentCount: 0 },
      submissions: [{ status: 'submitted' }],
    });

    expect(readiness.concerns).toEqual(['2 entries are waiting for review.']);
  });

  it('treats sent or submitted result history as closeout submission evidence', () => {
    expect(
      buildCloseoutReadiness({
        classes: [],
        entries: [],
        incidents: { reportableCount: 0, urgentCount: 0 },
        submissions: [{ status: 'submitted' }],
      })
    ).toMatchObject({ hasConcerns: false, concerns: [] });
  });

  it('does not count an undone "Mark as submitted" record as closeout evidence (MYK9-2432)', () => {
    expect(
      buildCloseoutReadiness({
        classes: [],
        entries: [],
        incidents: { reportableCount: 0, urgentCount: 0 },
        submissions: [{ status: 'submitted', withdrawn_at: '2026-11-14T19:00:00Z' }],
      }).concerns
    ).toEqual(['No result submission has been recorded for this show.']);
  });

  // Codex review of #2681: holding the close until both reads succeed stranded
  // an offline secretary; reading them as empty hid open incidents. Unread is
  // listed as its own concern, and the close stays available.
  it('lists unread incidents and submissions as concerns instead of claiming none', () => {
    expect(
      buildCloseoutReadiness({ classes: [], entries: [], incidents: null, submissions: null })
    ).toMatchObject({
      hasConcerns: true,
      concerns: [
        'Result submissions could not be checked, so whether results were sent is unknown.',
        'The incident log could not be checked, so open reportable incidents are unknown.',
      ],
    });
  });

  it('selects only open show hierarchy rows for cascade', () => {
    expect(
      selectCloseoutCascadeTargets({
        show: { id: 'show-1', status: 'in_progress' },
        trials: [
          { id: 'trial-open', status: 'in_progress' },
          { id: 'trial-done', status: 'completed' },
          { id: 'trial-cancelled', status: 'cancelled' },
        ],
        classes: [
          { id: 'class-open', status: 'In Progress' },
          { id: 'class-done', status: 'Complete' },
          { id: 'class-cancelled', status: 'Cancelled' },
        ],
      })
    ).toEqual({
      showId: 'show-1',
      trialIds: ['trial-open'],
      classIds: ['class-open'],
    });
  });

  it('recognizes completed and Complete as closed out', () => {
    expect(isShowClosedOut('completed')).toBe(true);
    expect(isShowClosedOut('Complete')).toBe(true);
    expect(isShowClosedOut('in_progress')).toBe(false);
  });
});
