import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import {
  availabilitySentence,
  availabilityTone,
  upcomingReleaseDate,
  waitlistRefusalSentence,
} from '../capacityBreakdown';
import { JudgeDayStatsCards } from '../JudgeDayStatsCards';

const day = (over: Partial<JudgeDayCapacity> = {}): JudgeDayCapacity => ({
  judgeId: 'j',
  judgeName: 'Judge',
  showDate: '2026-12-20',
  capacity: 125,
  confirmedCount: 115,
  waitlistCount: 4,
  mailInReserved: 10,
  availableSpots: 0,
  classIds: [],
  classNames: [],
  ...over,
});

const openWaitlist = { state: 'open' as const, limit: null, taken: 0, closesAt: null };

describe('capacity breakdown', () => {
  it('explains a day that is full online only because of the mail-in hold', () => {
    expect(availabilitySentence(day(), 'Dec 20', openWaitlist)).toBe(
      'All online spots are taken, so online entries go to the waitlist. 10 spots are reserved for mail-in entries until Dec 20.'
    );
    expect(availabilityTone(day())).toBe('exhausted');
  });

  it('is open, over, and no-limit as separate states', () => {
    expect(availabilityTone(day({ availableSpots: 7, confirmedCount: 108 }))).toBe('open');
    expect(availabilityTone(day({ confirmedCount: 128 }))).toBe('over');
    expect(availabilitySentence(day({ capacity: 0 }), null, openWaitlist)).toMatch(/limit is 0/);
    expect(availabilityTone(day({ capacity: 0 }))).toBe('exhausted');
    expect(availabilitySentence(day({ availableSpots: 1, mailInReserved: 0 }), null)).toBe(
      '1 spot is open for online entries.'
    );
  });

  it('shows the release date only while automatic release is still ahead', () => {
    const r = { autoRelease: true, releaseDate: '2026-12-20' };
    expect(upcomingReleaseDate(r, '2026-12-15')).toBe('2026-12-20');
    expect(upcomingReleaseDate(r, '2026-12-20')).toBeNull();
    expect(upcomingReleaseDate({ ...r, autoRelease: false }, '2026-12-15')).toBeNull();
    expect(upcomingReleaseDate(undefined, '2026-12-15')).toBeNull();
  });

  it('renders the breakdown with the held card and the reason', () => {
    render(<JudgeDayStatsCards judgeDay={day()} />);
    expect(screen.getByText('Spots taken')).toBeInTheDocument();
    expect(screen.getByText('Held for mail-in')).toBeInTheDocument();
    expect(screen.queryByText(/% full/)).not.toBeInTheDocument();
    const hero = screen.getByTestId('available-online');
    expect(hero).toHaveAttribute('data-tone', 'exhausted');
    expect(hero).toHaveTextContent('10 spots are reserved for mail-in entries');
  });

  it('does not call a zero limit over-limit and hides the release date when nothing is held', () => {
    const release = { autoRelease: true, releaseDate: '2999-01-01' };
    const { unmount } = render(
      <JudgeDayStatsCards judgeDay={day({ capacity: 0 })} mailInRelease={release} />
    );
    expect(screen.queryByText(/over the limit/)).not.toBeInTheDocument();
    unmount();
    render(<JudgeDayStatsCards judgeDay={day({ mailInReserved: 0 })} mailInRelease={release} />);
    expect(screen.queryByText(/Released/)).not.toBeInTheDocument();
  });

  it('shows the release date on the held card while spots are held and release is ahead', () => {
    render(
      <JudgeDayStatsCards
        judgeDay={day()}
        mailInRelease={{ autoRelease: true, releaseDate: '2999-01-01' }}
      />
    );
    expect(screen.getByText('Released Jan 1')).toBeInTheDocument();
    expect(screen.getByTestId('available-online')).toHaveTextContent('until Jan 1');
  });

  it('says when the show waitlist is full or closed, and nothing while it is open or unread', () => {
    expect(waitlistRefusalSentence(null)).toBeNull();
    expect(
      waitlistRefusalSentence({ state: 'open', limit: 40, taken: 12, closesAt: null })
    ).toBeNull();
    expect(waitlistRefusalSentence({ state: 'full', limit: 40, taken: 40, closesAt: null })).toBe(
      'The waitlist for this show is full (40 of 40 entries for the whole show), so an entry that does not fit is turned away instead of waitlisted.'
    );
    expect(
      waitlistRefusalSentence({ state: 'closed', limit: null, taken: 3, closesAt: null })
    ).toMatch(/has closed/);
  });

  it('prints the waitlist line in the Available online panel only when refused', () => {
    const { rerender } = render(<JudgeDayStatsCards judgeDay={day()} waitlistState={null} />);
    expect(screen.queryByTestId('waitlist-refusal')).not.toBeInTheDocument();
    rerender(
      <JudgeDayStatsCards
        judgeDay={day()}
        waitlistState={{ state: 'full', limit: 5, taken: 5, closesAt: null }}
      />
    );
    expect(screen.getByTestId('waitlist-refusal')).toHaveTextContent(
      'The waitlist for this show is full (5 of 5 entries for the whole show)'
    );
  });
});
