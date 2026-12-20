import { describe, expect, it } from 'vitest';

import type { FinishListItem } from '@/features/show-closeout/finishList';

import { finishActionLabel, layoutFinishList } from './finishLayout';

const item = (key: string, state: FinishListItem['state'], extra: Partial<FinishListItem> = {}) =>
  ({
    key,
    state,
    label: key,
    href: state === 'done' ? null : `/to/${key}`,
    opensClassList: false,
    ...extra,
  }) as FinishListItem;

describe('layoutFinishList (MYK9-3249)', () => {
  const items = [
    item('pending-review', 'open'),
    item('payment-due', 'open'),
    item('unreleased', 'done'),
    item('akc-judge', 'open', { isJudgeSignOff: true }),
    item('akc-results-file', 'open', { isSubmission: true }),
    item('close', 'open'),
  ];

  it('promotes the first open line once and leaves it out of the groups', () => {
    const layout = layoutFinishList(items, { judgeDaysShown: true });

    expect(layout.next?.key).toBe('pending-review');
    expect(layout.review.map(line => line.key)).toEqual(['payment-due', 'unreleased']);
    expect(layout.wrapUp.map(line => line.key)).toEqual(['akc-results-file', 'close']);
  });

  it('keeps the initials line in the review group when no judge-day column is shown', () => {
    const layout = layoutFinishList(items, { judgeDaysShown: false });

    expect(layout.review.map(line => line.key)).toContain('akc-judge');
  });

  it('keeps the quiet collected tick in the list once every initial is in', () => {
    const layout = layoutFinishList(
      [item('akc-judge', 'done', { isJudgeSignOff: true }), item('close', 'open')],
      { judgeDaysShown: true }
    );

    expect(layout.review.map(line => line.key)).toEqual(['akc-judge']);
  });

  it('promotes the initials line when it is first, even with the judge-day column shown', () => {
    const layout = layoutFinishList(items.slice(2), { judgeDaysShown: true });

    expect(layout.next?.key).toBe('akc-judge');
    expect(finishActionLabel(layout.next!)).toBe('Record initials');
  });

  it('never promotes a done, unknown or information line', () => {
    const layout = layoutFinishList(
      [item('a', 'done'), item('b', 'unknown'), item('c', 'info'), item('close', 'open')],
      { judgeDaysShown: false }
    );

    expect(layout.next?.key).toBe('close');
  });

  it('words each action for its line', () => {
    expect(finishActionLabel(item('pending-review', 'open'))).toBe('Review entries');
    expect(finishActionLabel(item('close', 'open'))).toBe('Close the show');
    expect(
      finishActionLabel(item('x', 'open', { isSubmission: true, label: 'Submit to AKC' }))
    ).toBe('Submit results');
    expect(
      finishActionLabel(
        item('x', 'open', { isJudgeSignOff: true, label: '1 judge day needs signature' })
      )
    ).toBe('Collect signatures');
  });
});
