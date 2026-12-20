import { describe, expect, it } from 'vitest';

import {
  countPublishAttention,
  getPublishRequirementsHref,
  publishBlockerActionLabel,
  requirementActionLabel,
  savedShowBlockerHref,
  splitRequirementMessage,
  withoutBlockerDuplicates,
} from '../publishAttention';
import type { PublishBlocker } from '../publishBlockers';

const b = (key: string): PublishBlocker => ({ key, waitingOn: null, eta: null });

describe('countPublishAttention (MYK9-3285)', () => {
  it('counts every row of both kinds on a draft whose check answered', () => {
    expect(
      countPublishAttention({
        isDraft: true,
        required: { state: 'ready', blockers: [b('premium_not_published')] },
        registryItemCount: 2,
        registryUnread: false,
      })
    ).toEqual({ count: 3, unread: false });
  });

  it('keeps the registry rows but makes the count a floor while publishing is unchecked', () => {
    for (const state of ['checking', 'offline'] as const) {
      expect(
        countPublishAttention({
          isDraft: true,
          required: { state, blockers: [] },
          registryItemCount: 2,
          registryUnread: false,
        })
      ).toEqual({ count: 2, unread: true });
    }
    expect(
      countPublishAttention({
        isDraft: true,
        required: { state: 'failed', blockers: [], retry: () => undefined },
        registryItemCount: 0,
        registryUnread: false,
      })
    ).toEqual({ count: 0, unread: true });
  });

  it('counts only the registry rows once the show is public, and an unread registry check is a floor', () => {
    expect(
      countPublishAttention({
        isDraft: false,
        required: { state: 'ready', blockers: [] },
        registryItemCount: 1,
        registryUnread: false,
      })
    ).toEqual({ count: 1, unread: false });
    expect(
      countPublishAttention({
        isDraft: false,
        required: { state: 'ready', blockers: [] },
        registryItemCount: 0,
        registryUnread: true,
      })
    ).toEqual({ count: 0, unread: true });
  });
});

describe('publish requirement links and words (MYK9-3285)', () => {
  it('lands on the publish requirements of the Needs Attention tab', () => {
    expect(getPublishRequirementsHref('s 1')).toBe('/shows/s%201/attention#publish-requirements');
  });

  it("sends each blocker where it is fixed, and leaves someone else's step without a link", () => {
    expect(savedShowBlockerHref(b('premium_not_published'), 's1', 'c1', false)).toContain('s1');
    expect(savedShowBlockerHref(b('entry_dates_missing'), 's1', 'c1', false)).toContain('s1');
    expect(savedShowBlockerHref(b('club_not_approved'), 's1', 'c1', true)).toBeUndefined();
    expect(savedShowBlockerHref(b('payouts_not_enabled'), 's1', 'c1', false)).toBeUndefined();
    expect(savedShowBlockerHref(b('payouts_not_enabled'), 's1', 'c1', true)).toContain('c1');
  });

  it('names the action, and says "Fix it" only when nothing shorter fits', () => {
    expect(publishBlockerActionLabel(b('premium_not_published'))).toBe('Edit premium list');
    expect(publishBlockerActionLabel(b('something_new'))).toBe('Fix it');
    expect(requirementActionLabel('eventNumber')).toBe('Add event number');
    expect(requirementActionLabel('judges')).toBe('Assign judge');
    expect(requirementActionLabel('recordingFee')).toBe('Fix it');
    expect(requirementActionLabel('secretaryContact')).toBe('Review personnel');
  });

  it('splits a requirement into its line and hint without changing a word', () => {
    expect(
      splitRequirementMessage(
        'AKC requires a judge for link-one. Assign one to its classes in Select classes.'
      )
    ).toEqual({
      line: 'AKC requires a judge for link-one.',
      hint: 'Assign one to its classes in Select classes.',
    });
    expect(splitRequirementMessage('One sentence only.')).toEqual({
      line: 'One sentence only.',
      hint: null,
    });
  });
});

describe('withoutBlockerDuplicates (MYK9-3285)', () => {
  const items = [
    { id: 'entryWindow' as const, message: 'Entry dates are missing.' },
    { id: 'eventNumber' as const, message: 'Event number is missing.' },
  ];

  it('drops the warn-only row the server already lists as required', () => {
    const out = withoutBlockerDuplicates(items, {
      state: 'ready',
      blockers: [b('entry_dates_missing')],
    });
    expect(out.map(i => i.id)).toEqual(['eventNumber']);
  });

  it('keeps every row while the server has not answered, or names something else', () => {
    expect(withoutBlockerDuplicates(items, { state: 'checking', blockers: [] })).toBe(items);
    expect(
      withoutBlockerDuplicates(items, { state: 'ready', blockers: [b('payouts_not_enabled')] })
    ).toEqual(items);
  });
});
