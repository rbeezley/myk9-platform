import { describe, expect, it } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import {
  availabilitySentence,
  availabilityTone,
  upcomingReleaseDate,
  waitlistRefusalSentence,
} from '../capacityBreakdown';
import { entryAccessFor } from '../entryAccess';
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

// A window with no days never blocks; the clock is fixed so "today" is the 16th, Chicago time.
const NOW = new Date('2026-12-16T18:00:00Z');
const OPEN = { entryWindow: {}, timeZone: 'America/Chicago', now: NOW };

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
    render(<JudgeDayStatsCards {...OPEN} judgeDay={day()} />);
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
      <JudgeDayStatsCards {...OPEN} judgeDay={day({ capacity: 0 })} mailInRelease={release} />
    );
    expect(screen.queryByText(/over the limit/)).not.toBeInTheDocument();
    unmount();
    render(
      <JudgeDayStatsCards {...OPEN} judgeDay={day({ mailInReserved: 0 })} mailInRelease={release} />
    );
    expect(screen.queryByText(/Released/)).not.toBeInTheDocument();
  });

  it('shows the release date on the held card while spots are held and release is ahead', () => {
    render(
      <JudgeDayStatsCards
        {...OPEN}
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
    const { rerender } = render(
      <JudgeDayStatsCards {...OPEN} judgeDay={day()} waitlistState={null} />
    );
    expect(screen.queryByTestId('waitlist-refusal')).not.toBeInTheDocument();
    rerender(
      <JudgeDayStatsCards
        {...OPEN}
        judgeDay={day()}
        waitlistState={{ state: 'full', limit: 5, taken: 5, closesAt: null }}
      />
    );
    expect(screen.getByTestId('waitlist-refusal')).toHaveTextContent(
      'The waitlist for this show is full (5 of 5 entries for the whole show)'
    );
  });

  describe('entry access (MYK9-3147)', () => {
    // The Dec 14-20 show: entries closed Dec 11, today is Dec 16.
    const closedWindow = { entryOpenDate: '2026-12-01', entryCloseDate: '2026-12-11' };
    const access = (over: Partial<Parameters<typeof entryAccessFor>[0]> = {}) =>
      entryAccessFor({
        window: closedWindow,
        timeZone: 'America/Chicago',
        showDate: '2026-12-14',
        now: NOW,
        ...over,
      }).access;

    it('tells the five states apart', () => {
      expect(access()).toBe('day_over');
      expect(access({ showDate: '2026-12-18' })).toBe('closed');
      expect(access({ showDate: '2026-12-18', window: { entryOpenDate: '2026-12-20' } })).toBe(
        'not_yet_open'
      );
      expect(access({ showDate: '2026-12-16', window: {} })).toBe('open');
      expect(access({ showDate: '2026-12-18', window: { entryCloseDate: '2026-12-16' } })).toBe(
        'open'
      );
      expect(access({ window: undefined })).toBe('unknown');
    });

    it('does not read a closed waitlist as closed entries', () => {
      render(
        <JudgeDayStatsCards
          {...OPEN}
          judgeDay={day({ showDate: '2026-12-18', availableSpots: 123, confirmedCount: 2 })}
          waitlistState={{ state: 'closed', limit: null, taken: 0, closesAt: null }}
        />
      );
      expect(screen.getByTestId('entry-access-headline')).toHaveTextContent('Available online');
      expect(screen.getByTestId('available-online')).toHaveAttribute('data-tone', 'open');
    });

    it.each([
      [
        'closed',
        '2026-12-18',
        closedWindow,
        'Online entries closed',
        'Entries closed Dec 11 at 11:59 PM CST',
      ],
      ['past day', '2026-12-14', closedWindow, 'This day has passed', 'behind us'],
      [
        'not yet open',
        '2026-12-18',
        { entryOpenDate: '2026-12-20' },
        'Online entries not open yet',
        'Entries open Dec 20 at 12:00 AM CST',
      ],
    ])(
      'leads with %s, keeps the unused spots, and is not green',
      (_n, showDate, window, head, text) => {
        render(
          <JudgeDayStatsCards
            {...OPEN}
            entryWindow={window}
            judgeDay={day({ showDate, availableSpots: 123, confirmedCount: 2, mailInReserved: 0 })}
          />
        );
        const hero = screen.getByTestId('available-online');
        expect(hero).toHaveAttribute('data-tone', 'closed');
        expect(screen.getByTestId('entry-access-headline')).toHaveTextContent(head);
        expect(hero).toHaveTextContent('123 unused spots');
        expect(hero).toHaveTextContent(text);
        expect(hero).not.toHaveTextContent('open for online entries');
      }
    );

    it('does not call a full or over-limit day unused, and hides the waitlist refusal', () => {
      const closedProps = { ...OPEN, entryWindow: closedWindow };
      const refused = { state: 'full' as const, limit: 5, taken: 5, closesAt: null };
      const { rerender } = render(
        <JudgeDayStatsCards
          {...closedProps}
          judgeDay={day({ showDate: '2026-12-18', availableSpots: 0, mailInReserved: 3 })}
          waitlistState={refused}
        />
      );
      const hero = screen.getByTestId('available-online');
      expect(hero).not.toHaveTextContent('even though spots are unused');
      expect(hero).toHaveTextContent('Exhibitors can no longer enter this day online.');
      expect(hero).toHaveTextContent('3 spots are held for mail-in entries.');
      expect(screen.queryByTestId('waitlist-refusal')).not.toBeInTheDocument();
      rerender(
        <JudgeDayStatsCards
          {...closedProps}
          judgeDay={day({ showDate: '2026-12-18', confirmedCount: 128, availableSpots: 0 })}
        />
      );
      expect(screen.getByTestId('available-online')).not.toHaveTextContent(
        'even though spots are unused'
      );
    });

    it('claims nothing while the window is unread', () => {
      render(
        <JudgeDayStatsCards
          {...OPEN}
          entryWindow={undefined}
          judgeDay={day({ availableSpots: 5 })}
        />
      );
      const hero = screen.getByTestId('available-online');
      expect(hero).toHaveAttribute('data-tone', 'closed');
      expect(hero).toHaveTextContent('could not be read');
    });
  });
});
