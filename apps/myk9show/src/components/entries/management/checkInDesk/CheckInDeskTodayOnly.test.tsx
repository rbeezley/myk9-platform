import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import type { CheckInStatus } from '@myk9/core';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import { CheckInDesk } from './CheckInDesk';
import { pickExhibitor } from './storedRowsTestUtils';

const h = vi.hoisted(() => ({ updateReplicatedCheckInStatus: vi.fn() }));

vi.mock('@/services/show-day/checkInStatus', () => ({
  updateReplicatedCheckInStatus: h.updateReplicatedCheckInStatus,
}));

vi.mock('@/pages/secretary/useShowDeskScheduleRead', () => ({
  useShowDeskScheduleRead: () => ({
    readPending: false,
    readFailed: false,
    retry: vi.fn(),
    trials: [
      {
        id: 'trial-1',
        showId: 'show-1',
        name: 'Trial 1',
        trialNumber: '1',
        trialDate: '2026-07-08',
        timezone: 'America/New_York',
      },
      {
        id: 'trial-3',
        showId: 'show-1',
        name: 'Trial 3',
        trialNumber: '3',
        trialDate: '',
        timezone: 'America/New_York',
      },
      {
        id: 'trial-2',
        showId: 'show-1',
        name: 'Trial 2',
        trialNumber: '2',
        trialDate: '2026-07-09',
        timezone: 'America/New_York',
      },
    ],
    trialClasses: {
      'trial-1': [
        { id: 'class-1', element: 'Container', level: 'Novice', section: 'A', startTime: '09:00' },
      ],
      'trial-3': [
        { id: 'class-3', element: 'Exterior', level: 'Novice', section: 'A', startTime: '09:00' },
      ],
      'trial-2': [
        { id: 'class-2', element: 'Interior', level: 'Novice', section: 'A', startTime: '09:00' },
      ],
    },
  }),
}));

const NOW = new Date('2026-07-08T16:00:00.000Z');

function entry(
  dogId: string,
  dogName: string,
  tomorrow: CheckInStatus,
  extraClasses: [string, CheckInStatus][] = []
): EntryManagementEntry {
  const cls = (id: string, classId: string, name: string, checkInStatus: CheckInStatus) => ({
    id,
    classId,
    name,
    number: '1',
    fee: 25,
    status: 'entered' as const,
    checkInStatus,
  });
  return {
    id: `entry-${dogId}`,
    registrationId: 'reg-1',
    entryNumber: '114',
    showId: 'show-1',
    dogId,
    dogName,
    ownerName: 'Alice Martin',
    ownerEmail: 'alice@example.com',
    handlerName: 'Alice Martin',
    handlerId: 'person-1',
    ownerId: 'person-1',
    classes: [
      cls(`entry-${dogId}`, 'class-1', 'Container Novice A', 'no-status'),
      cls(`entry-${dogId}-2`, 'class-2', 'Interior Novice A', tomorrow),
      ...extraClasses.map(([id, status]) =>
        cls(`entry-${dogId}-${id}`, id, 'Exterior Novice A', status)
      ),
    ],
    totalFee: 50,
    paidAmount: 50,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    submittedAt: NOW,
    lastUpdated: NOW,
    armbandNumber: '114',
  };
}

const props = { showId: 'show-1', loading: false, unknown: false, onRetry: vi.fn() };

describe('Check-in desk says one tap covers today only (MYK9-2960)', () => {
  beforeEach(() => {
    h.updateReplicatedCheckInStatus.mockReset();
    h.updateReplicatedCheckInStatus.mockResolvedValue(null);
  });

  it('labels the button and today’s line on a multi-day card, and checks in only today', async () => {
    const { user } = render(
      <CheckInDesk {...props} currentDate={NOW} entries={[entry('dog-1', 'Poppy', 'conflict')]} />
    );
    pickExhibitor();
    const card = screen.getByRole('article', { name: 'Poppy' });
    expect(within(card).getByText('Today')).toBeInTheDocument();
    const button = within(card).getByRole('button', {
      name: 'Check in 1 run today, Poppy',
    });
    expect(button).toHaveTextContent('Check in 1 run today');

    await user.click(button);

    await waitFor(() => expect(h.updateReplicatedCheckInStatus).toHaveBeenCalledTimes(1));
    expect(h.updateReplicatedCheckInStatus).toHaveBeenCalledWith('entry-dog-1', 'checked-in');
  });

  it.each<CheckInStatus>(['no-status', 'checked-in', 'at-gate', 'in-ring', 'pulled'])(
    'does not tag a %s class with no trial date as Today',
    status => {
      render(
        <CheckInDesk
          {...props}
          currentDate={NOW}
          entries={[entry('dog-1', 'Poppy', 'no-status', [['class-3', status]])]}
        />
      );
      pickExhibitor();
      const card = screen.getByRole('article', { name: 'Poppy' });
      expect(within(card).getAllByText('Today')).toHaveLength(1);
    }
  );

  it('says today on Check in all when the exhibitor has other days', () => {
    render(
      <CheckInDesk
        {...props}
        currentDate={NOW}
        entries={[entry('dog-1', 'Poppy', 'no-status'), entry('dog-2', 'Rex', 'no-status')]}
      />
    );
    pickExhibitor();
    expect(
      screen.getByRole('button', { name: "Check in both dogs today, today's classes only" })
    ).toHaveTextContent('Check in both dogs today');
  });
});
