/** "Open check-in desk" on Show Desk, on show days only (MYK9-3588). */
import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { ShowDeskCheckInDoor, useCheckInDoor } from '../ShowDeskCheckInDoor';

vi.mock('@/pages/secretary/useShowDeskScheduleRead', () => ({
  useShowDeskScheduleRead: () => ({
    trials: [
      { id: 'trial-1', showId: 'show-1', trialDate: '2026-07-08', timezone: 'America/New_York' },
    ],
    trialClasses: { 'trial-1': [{ id: 'class-1', element: 'Container', level: 'Novice' }] },
  }),
}));

const NONE = new Map();

function Door({ now }: { now: Date }) {
  const tally = useCheckInDoor('show-1', NONE, now);
  return tally ? <ShowDeskCheckInDoor showId="show-1" tally={tally} /> : <p>no door</p>;
}

describe('Show Desk check-in door', () => {
  it('links to the one Check-in desk on a show day', () => {
    render(<Door now={new Date('2026-07-08T16:00:00.000Z')} />);
    expect(screen.getByRole('link', { name: /Open check-in desk/ })).toHaveAttribute(
      'href',
      '/shows/show-1/entries?tab=exceptions&exception=check-in'
    );
  });

  it('is not there when the show does not run today', () => {
    render(<Door now={new Date('2026-07-07T16:00:00.000Z')} />);
    expect(screen.getByText('no door')).toBeInTheDocument();
  });

  it('counts today’s dogs', () => {
    render(<ShowDeskCheckInDoor showId="show-1" tally={{ total: 68, in: 42, partial: 1 }} />);
    expect(screen.getByRole('link')).toHaveTextContent('42 of 68 dogs checked in');
  });
});
