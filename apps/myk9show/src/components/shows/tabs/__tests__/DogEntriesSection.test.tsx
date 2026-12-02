import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import { DogEntriesSection } from '../DogEntriesSection';
import type { DogEntriesGroup } from '@/hooks/useShowEntriesForUser';

const mockTrials = vi.hoisted(() => ({ data: [] as Array<{ id: string; timezone?: string }> }));
vi.mock('@/hooks/queries/useShowTrials', () => ({
  useShowTrials: () => ({ data: mockTrials.data }),
}));

const group: DogEntriesGroup = {
  dogId: 'dog-1',
  dogName: 'Maggie',
  entries: [
    {
      entryId: 'entry-1',
      classId: 'class-1',
      trialId: 'trial-1',
      dogId: 'dog-1',
      dogName: 'Maggie',
      armband: '42',
      queue: { kind: 'waiting-unknown' },
      element: 'Detective',
      level: 'Novice',
      section: '',
      classTitle: 'Detective Novice',
      trialDate: '2026-05-09',
      dayLabel: 'Saturday, May 9',
      trialName: 'Trial 1',
      startTime: '8:00 AM',
      judgeName: 'Richard Beezley',
      dogsAhead: 2,
      entryStatus: 'confirmed',
      paymentStatus: 'paid',
      hasResult: false,
    },
  ],
};

describe('DogEntriesSection', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('where the row links (MYK9-2134)', () => {
    const at = (iso: string) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(iso));
      mockTrials.data = [{ id: 'trial-1', timezone: 'America/Los_Angeles' }];
    };

    it('links to My Shows before the trial day', () => {
      at('2026-05-08T20:00:00Z');
      render(<DogEntriesSection group={group} showId="show-1" />);
      expect(screen.getByRole('link')).toHaveAttribute('href', '/exhibitor/entries');
    });

    it('links to Ringside on the trial day in the trial zone', () => {
      at('2026-05-10T03:00:00Z');
      render(<DogEntriesSection group={group} showId="show-1" />);
      expect(screen.getByRole('link')).toHaveAttribute('href', '/at-show/show-1');
    });

    it('keeps a private entry private: no result shown and no link to the class page', () => {
      at('2026-05-09T20:00:00Z');
      render(
        <DogEntriesSection
          group={{
            ...group,
            entries: [{ ...group.entries[0], hasResult: false, result: undefined }],
          }}
          showId="show-1"
        />
      );
      expect(screen.queryByText('Qualified')).not.toBeInTheDocument();
      expect(screen.queryByText('Not qualified')).not.toBeInTheDocument();
      expect(screen.getByRole('link').getAttribute('href')).not.toContain('/classes/');
    });
  });

  it('shows armband once in the dedicated run detail column', () => {
    render(<DogEntriesSection group={group} showId="show-1" />);

    expect(screen.queryByText('Armband 42')).not.toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
  });

  it('does not repeat the page-level schedule message for each dog', () => {
    render(
      <DogEntriesSection
        group={{
          ...group,
          entries: [
            { ...group.entries[0], entryId: 'entry-1', armband: '', startTime: '', judgeName: '' },
            { ...group.entries[0], entryId: 'entry-2', armband: '', startTime: '', judgeName: '' },
          ],
        }}
        showId="show-1"
      />
    );

    expect(
      screen.queryByText('Schedule details will appear here when the show publishes them.')
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Time pending')).not.toBeInTheDocument();
    expect(screen.queryByText('Armband pending')).not.toBeInTheDocument();
    expect(screen.queryByText('TBD')).not.toBeInTheDocument();
    expect(screen.queryByText('No #')).not.toBeInTheDocument();
  });

  it('labels past entries without results as awaiting results, not upcoming', () => {
    render(
      <DogEntriesSection
        group={{
          ...group,
          entries: [
            {
              ...group.entries[0],
              trialDate: '2020-05-09',
              dayLabel: 'Saturday, May 9',
              hasResult: false,
            },
          ],
        }}
        showId="show-1"
      />
    );

    expect(screen.getByText('Awaiting results')).toBeInTheDocument();
    expect(screen.queryByText('Upcoming')).not.toBeInTheDocument();
  });

  it('renders a released qualification and time in the entry row', () => {
    render(
      <DogEntriesSection
        group={{
          ...group,
          entries: [
            {
              ...group.entries[0],
              hasResult: true,
              result: { qualified: true, time: '0:38.50' },
            },
          ],
        }}
        showId="show-1"
      />
    );

    expect(screen.getByText('Qualified')).toBeInTheDocument();
    expect(screen.getByText('0:38.50')).toBeInTheDocument();
    expect(screen.queryByText('Awaiting results')).not.toBeInTheDocument();
  });

  it.each([
    { qualified: true, chip: 'Qualified' },
    { qualified: false, chip: 'Not qualified' },
  ])(
    'labels a $chip result preliminary until the judge initials, with its placement from posting',
    ({ qualified, chip }) => {
      // buildScheduleResult gives a placement only once posted; "preliminary" lasts until the
      // judge initials (MYK9-2709).
      const renderWith = (result: { placement?: number; isPreliminary: boolean }) =>
        render(
          <DogEntriesSection
            group={{
              ...group,
              entries: [
                {
                  ...group.entries[0],
                  hasResult: true,
                  result: { qualified, time: '0:52.40', ...result },
                },
              ],
            }}
            showId="show-1"
          />
        );

      const unposted = renderWith({ isPreliminary: true });
      let badge = screen.getByTestId('entry-result-badge');
      expect(within(badge).getByText(chip)).toBeInTheDocument();
      expect(within(badge).getByText('preliminary')).toBeInTheDocument();
      expect(screen.queryByText(/1st/)).not.toBeInTheDocument();
      unposted.unmount();

      const posted = renderWith({ placement: 1, isPreliminary: true });
      badge = screen.getByTestId('entry-result-badge');
      expect(within(badge).getByText('preliminary')).toBeInTheDocument();
      if (qualified) expect(within(badge).getByText(/1st/)).toBeInTheDocument();
      posted.unmount();

      renderWith({ placement: 1, isPreliminary: false });
      badge = screen.getByTestId('entry-result-badge');
      expect(within(badge).getByText(chip)).toBeInTheDocument();
      expect(within(badge).queryByText('preliminary')).not.toBeInTheDocument();
      if (qualified) expect(within(badge).getByText(/1st/)).toBeInTheDocument();
    }
  );

  it('uses the canonical pending-review label for an entry awaiting review', () => {
    render(
      <DogEntriesSection
        group={{
          ...group,
          entries: [{ ...group.entries[0], entryStatus: 'submitted' }],
        }}
        showId="show-1"
      />
    );

    expect(screen.getByText('Pending review')).toBeInTheDocument();
    expect(screen.queryByText('Not accepted')).not.toBeInTheDocument();
  });
  it('names a secretary class change in plain words (MYK9-1232)', () => {
    render(
      <DogEntriesSection
        group={{ ...group, entries: [{ ...group.entries[0], movedUpFrom: 'Detective Novice' }] }}
        showId="show-1"
      />
    );

    expect(screen.getByText(/Class changed from Detective Novice/)).toBeInTheDocument();
    expect(screen.queryByText(/moved up/i)).not.toBeInTheDocument();
  });
});

describe('DogEntriesSection unset judge (MYK9-1846)', () => {
  it('says Judge to be announced for a stored TBD, never Judge TBD or a doubled Judge', () => {
    render(
      <DogEntriesSection
        group={{ ...group, entries: [{ ...group.entries[0]!, judgeName: 'TBD' }] }}
        showId="show-1"
      />
    );
    expect(screen.getByText(/Judge to be announced/)).toBeInTheDocument();
    expect(screen.queryByText(/Judge TBD|Judge Judge|Judge:/)).not.toBeInTheDocument();
  });
});
