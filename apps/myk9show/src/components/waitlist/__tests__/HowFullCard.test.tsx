import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ shows: [] as { id: string; maxTotalEntries?: number }[] }));
vi.mock('@/store/showStore', () => ({
  useShowStore: (select: (state: typeof store) => unknown) => select(store),
}));

import { render, screen } from '@/test/utils/testUtils';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import { HowFullCard } from '../HowFullCard';

const day: JudgeDayCapacity = {
  judgeId: 'j1',
  judgeName: 'Jane Doe',
  showDate: '2026-05-01',
  capacity: 125,
  confirmedCount: 100,
  waitlistCount: 8,
  mailInReserved: 10,
  availableSpots: 15,
  classIds: ['c1'],
  classNames: ['Novice A'],
};
const draw = (days: JudgeDayCapacity[], onViewWaitList = vi.fn()) =>
  render(<HowFullCard showId="s1" judgeDays={days} onViewWaitList={onViewWaitList} />);

describe('HowFullCard (MYK9-3712)', () => {
  beforeEach(() => {
    store.shows = [];
  });

  it("shows each judge-day's count, waiting and held mail-in places, and links to Entry limits", () => {
    draw([day]);
    expect(screen.getByText('100 of 125')).toBeInTheDocument();
    expect(screen.getByText('8 waiting · 10 mail-in reserved')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change limits' })).toHaveAttribute(
      'href',
      '/shows/s1?edit=true&editTab=limits&editFocus=judge-limits'
    );
  });

  it('says Full, and how far over a lowered limit a day is (MYK9-1006)', () => {
    draw([{ ...day, capacity: 2, confirmedCount: 3, availableSpots: 0, mailInReserved: 0 }]);
    expect(screen.getByText('· Full')).toBeInTheDocument();
    expect(screen.getByText(/1 over the limit/)).toBeInTheDocument();
    expect(screen.getByText(/limit was lowered/i)).toBeInTheDocument();
  });

  it.each([
    ['exactly at the limit is Full', { confirmedCount: 125, availableSpots: 0 }, true],
    ['under the limit is not Full', { confirmedCount: 124, availableSpots: 1 }, false],
  ])('%s, with no over-limit warning', (_name, over, full) => {
    draw([{ ...day, mailInReserved: 0, ...over }]);
    expect(screen.queryByText('· Full') !== null).toBe(full);
    expect(screen.queryByText(/over the limit/)).not.toBeInTheDocument();
    expect(screen.queryByText(/limit was lowered/i)).not.toBeInTheDocument();
  });

  // docs/INTENT.md: 44px touch floor (MYK9-3318).
  it('gives every judge-day button and the limits link a 44px touch target', () => {
    draw([day, { ...day, judgeId: 'j2', judgeName: 'John Smith' }]);
    const targets = [
      ...screen.getAllByRole('button', { name: /^Show who is waiting for / }),
      screen.getByRole('link', { name: 'Change limits' }),
    ];
    expect(targets).toHaveLength(3);
    for (const target of targets) expect(target.className).toMatch(/\bmin-h-11\b/);
  });

  it('opens a judge-day from the keyboard', async () => {
    const onViewWaitList = vi.fn();
    const { user } = draw([day], onViewWaitList);
    screen.getByRole('button', { name: /Show who is waiting for Jane Doe/ }).focus();
    await user.keyboard('{Enter}');
    expect(onViewWaitList).toHaveBeenCalledWith('j1', '2026-05-01');
  });

  it("states the whole show's limit, none, or nothing while the show is not loaded", () => {
    const { rerender } = draw([]);
    expect(screen.queryByTestId('show-entry-limit-line')).not.toBeInTheDocument();
    store.shows = [{ id: 's1' }];
    rerender(<HowFullCard showId="s1" judgeDays={[]} onViewWaitList={vi.fn()} />);
    expect(screen.getByText('Whole show: no limit')).toBeInTheDocument();
    store.shows = [{ id: 's1', maxTotalEntries: 125 }];
    rerender(<HowFullCard showId="s1" judgeDays={[{ ...day }]} onViewWaitList={vi.fn()} />);
    expect(screen.getByText('Whole show: 125 entries')).toBeInTheDocument();
  });
});
