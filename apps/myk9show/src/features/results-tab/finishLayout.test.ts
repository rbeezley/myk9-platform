import { describe, expect, it } from 'vitest';

import type { FinishListItem } from '@/features/show-closeout/finishList';

import { finishActionLabel, finishSubline, layoutFinishList, wrapUpNote } from './finishLayout';
import type { FinishStage } from './finishStage';

const item = (key: string, state: FinishListItem['state'], extra: Partial<FinishListItem> = {}) =>
  ({
    key,
    state,
    label: key,
    href: state === 'done' ? null : `/to/${key}`,
    opensClassList: false,
    ...extra,
  }) as FinishListItem;

const stage = (extra: Partial<FinishStage> = {}): FinishStage => ({
  closed: false,
  unpublished: false,
  statusUnknown: false,
  before: false,
  judgingAhead: false,
  startsOn: null,
  ...extra,
});

describe('an unpublished show (MYK9-3591)', () => {
  const items = [item('close', 'open')];

  it('never promotes Close or calls the show ready to close', () => {
    const unpublished = stage({ unpublished: true });
    const layout = layoutFinishList(items, { judgeDaysShown: false, stage: unpublished });

    expect(layout.next).toBeUndefined();
    expect(finishSubline(layout, unpublished)).toBe('Publish the show before closing');
    expect(wrapUpNote(items[0]!, items, layout, unpublished)).toBe(
      'A show can be closed once it is published.'
    );
  });
});

describe('a show whose status is not read (MYK9-3591)', () => {
  it('never promotes Close', () => {
    const layout = layoutFinishList([item('close', 'open')], {
      judgeDaysShown: false,
      stage: stage({ statusUnknown: true }),
    });

    expect(layout.next).toBeUndefined();
  });
});

describe('with something unread (MYK9-3591)', () => {
  it('recommends no step at all', () => {
    const items = [item('payment-due', 'open'), item('incidents', 'unknown')];
    const layout = layoutFinishList(items, { judgeDaysShown: false, stage: stage() });

    expect(layout.next).toBeUndefined();
    expect(layout.work.items).toContain(items[0]);
  });
});

describe('a next step Show Desk would not accept yet (MYK9-3591)', () => {
  const items = [item('unreleased', 'open'), item('payment-due', 'open')];
  const nextWith = (extra: { stale?: boolean }) =>
    layoutFinishList(items, { judgeDaysShown: false, stage: stage(), ...extra }).next?.key;

  it('is not offered from stale data', () => {
    expect(nextWith({ stale: true })).toBeUndefined();
  });

  it('never offers Close over work that is held back', () => {
    const held = [item('unreleased', 'open', { notYet: true }), item('close', 'open')];

    expect(layoutFinishList(held, { judgeDaysShown: false, stage: stage() }).next).toBeUndefined();
  });

  it('counts a partly unread line as not checked and offers nothing', () => {
    const layout = layoutFinishList([item('unreleased', 'open', { partlyUnknown: true })], {
      judgeDaysShown: false,
      stage: stage(),
    });

    expect(layout.next).toBeUndefined();
    expect(layout.unknownCount).toBe(1);
  });
});

describe('sending ahead of the results (MYK9-3591)', () => {
  const send = item('akc-results-file', 'open', { isSubmission: true });

  it.each(['unknown-counts', 'unscored', 'unfinished', 'unreleased'])(
    'does not promote the send while %s is outstanding',
    key => {
      const items = [item(key, key === 'unknown-counts' ? 'unknown' : 'open'), send];
      const layout = layoutFinishList(items, {
        judgeDaysShown: false,
        stage: stage({ judgingAhead: true }),
      });

      expect(layout.next?.isSubmission).toBeUndefined();
    }
  );

  it('promotes the send once nothing is missing', () => {
    const items = [item('unreleased', 'done'), send];
    const layout = layoutFinishList(items, { judgeDaysShown: false, stage: stage() });

    expect(layout.next?.key).toBe('akc-results-file');
  });
});

describe('posting ahead of judging (MYK9-3591)', () => {
  it('does not promote a line with nothing to do about it yet', () => {
    const items = [item('unreleased', 'open', { notYet: true }), item('payment-due', 'open')];
    const layout = layoutFinishList(items, { judgeDaysShown: false, stage: stage() });

    expect(layout.next?.key).toBe('payment-due');
  });
});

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
    const layout = layoutFinishList(items, { judgeDaysShown: true, stage: stage() });

    expect(layout.next?.key).toBe('pending-review');
    expect(layout.work.items.map(line => line.key)).toEqual(['payment-due', 'unreleased']);
    expect(layout.wrapUp.map(line => line.key)).toEqual(['akc-results-file', 'close']);
  });

  it('keeps the initials line in the review group when no judge-day column is shown', () => {
    const layout = layoutFinishList(items, { judgeDaysShown: false, stage: stage() });

    expect(layout.work.items.map(line => line.key)).toContain('akc-judge');
  });

  it('keeps the quiet collected tick in the list once every initial is in', () => {
    const layout = layoutFinishList(
      [item('akc-judge', 'done', { isJudgeSignOff: true }), item('close', 'open')],
      { judgeDaysShown: true, stage: stage() }
    );

    expect(layout.work.items.map(line => line.key)).toEqual(['akc-judge']);
  });

  it('promotes the initials line when it is first, even with the judge-day column shown', () => {
    const layout = layoutFinishList(items.slice(2), { judgeDaysShown: true, stage: stage() });

    expect(layout.next?.key).toBe('akc-judge');
    expect(finishActionLabel(layout.next!)).toBe('Record initials');
  });

  it('never promotes a done or information line', () => {
    const layout = layoutFinishList([item('a', 'done'), item('c', 'info'), item('close', 'open')], {
      judgeDaysShown: false,
      stage: stage(),
    });

    expect(layout.next?.key).toBe('close');
  });

  it('words each action for its line', () => {
    expect(finishActionLabel(item('pending-review', 'open'))).toBe('Review entries');
    expect(finishActionLabel(item('close', 'open'))).toBe('Close the show');
    expect(
      finishActionLabel(item('x', 'open', { isSubmission: true, label: 'Send results to AKC' }))
    ).toBe('Submit results');
    expect(
      finishActionLabel(
        item('x', 'open', { isJudgeSignOff: true, label: '1 judge day needs signature' })
      )
    ).toBe('Collect signatures');
  });

  const show = [
    item('unscored', 'open', { label: '2 classes still to be scored' }),
    item('pending-review', 'open'),
    item('handler-clash', 'info'),
    item('unreleased', 'done'),
    item('akc-results-file', 'open', { isSubmission: true, label: 'Send results to AKC' }),
    item('close', 'open'),
  ];
  const keys = (lines: FinishListItem[]) => lines.map(line => line.key);
  const layoutAt = (extra: Partial<FinishStage>, lines = show) =>
    layoutFinishList(lines, { judgeDaysShown: true, stage: stage(extra) });

  it('never promotes unscored dogs, or closing over them, before the last show day', () => {
    expect(layoutAt({ judgingAhead: true }).next?.key).toBe('pending-review');
    expect(layoutAt({ judgingAhead: true }, [show[0]!, show[5]!]).next).toBeUndefined();
    expect(layoutAt({}).next?.key).toBe('unscored');
  });

  it('lists everything still open on a closed show, and promotes nothing', () => {
    const layout = layoutAt({ closed: true });

    expect(layout.next).toBeUndefined();
    expect(layout.work.title).toBe('Still open');
    expect(keys(layout.work.items)).toEqual(['unscored', 'pending-review', 'akc-results-file']);
    expect(layout.wrapUp).toEqual([]);
    expect(layout.advice).toEqual([]);
    expect(finishSubline(layout, stage({ closed: true }))).toBe('Closed · 3 items still open');
  });

  it('before the first score shows only what is already waiting', () => {
    const layout = layoutAt({ before: true });

    expect(layout.next).toBeUndefined();
    expect(keys(layout.work.items)).toEqual(['pending-review']);
    expect(layout.advice).toEqual([]);
    expect(finishSubline(layout, stage({ before: true, startsOn: 'Mon, Feb 8' }))).toBe(
      'The show starts Mon, Feb 8'
    );
  });

  it('counts what is left and what was not checked', () => {
    const layout = layoutAt({}, [...show, item('incidents', 'unknown')]);

    expect(finishSubline(layout, stage())).toBe('3 items left before closing · 1 not checked');
    expect(wrapUpNote(show[5]!, show, layout, stage())).toBe(
      '3 items still open, 1 not checked. You can still close.'
    );
    expect(wrapUpNote(show[4]!, show, layout, stage())).toBe(
      'Results not complete: 2 classes still to be scored.'
    );
  });
});

describe('before the show starts (MYK9-2480)', () => {
  it('lists payments saved on this device, and a device that could not be read', () => {
    const items = [
      item('unscored', 'open'),
      item('desk-payments', 'open'),
      item('payment-due', 'open'),
    ];
    const layout = layoutFinishList(items, {
      judgeDaysShown: false,
      stage: stage({ before: true }),
    });
    const shown = [layout.next?.key, ...layout.work.items.map(line => line.key)];
    expect(shown).toContain('desk-payments');
    expect(shown).not.toContain('unscored');

    const unread = layoutFinishList([item('desk-payments', 'unknown')], {
      judgeDaysShown: false,
      stage: stage({ before: true }),
    });
    expect([unread.next?.key, ...unread.work.items.map(line => line.key)]).toContain(
      'desk-payments'
    );
  });
});
