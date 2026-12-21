/**
 * MYK9-1046 / MYK9-3294: on a show's day the page's Today panel is the one way
 * into Ringside, so the show card adds no link. The card still says when a
 * class's day is unknown. "Today" is the trial's calendar day in its own zone.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { day, makeClass, makeRow, NOW, toOrders } from '@/test/fixtures/myShowsFixtures';
import { makeUndatedClass, makeZonelessClass } from '@/test/fixtures/missingValuesFixtures';
import { MyShowsList } from './MyShowsList';
import type { MyEntry } from './my-entries-types';

function renderRows(rows: MyEntry[], now: Date = NOW) {
  return render(
    <MyShowsList
      filteredEntries={toOrders(rows, now)}
      source="confirmed"
      seenResultReleaseKeys={new Set<string>()}
      now={now}
      onCheckInDay={vi.fn()}
      onOpenCheckIn={vi.fn()}
      onOpenEdit={vi.fn()}
      onOpenReceipts={vi.fn()}
      onLeaveClass={vi.fn()}
    />
  );
}

const row = (trialDate: string, trialTimezone = 'America/Chicago') =>
  makeRow({
    id: 'e-juni',
    dogId: 'dog-juni',
    dogName: 'Juni',
    showId: 'show-heartland',
    showDate: day('2026-10-24'),
    showEndDate: day('2026-10-25'),
    classes: [makeClass({ trialDate: day(trialDate), trialTimezone })],
  });

describe('My Shows — a show day on the show card (MYK9-1046, MYK9-3294)', () => {
  // The page's Today panel is the one way into Ringside; the card adds no link of its own.
  it('adds no Ringside link to the card on a day one of the dogs runs', () => {
    renderRows([row('2026-10-24')]);
    expect(screen.queryByRole('link', { name: /where to be today/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/waiting on a trial date/i)).not.toBeInTheDocument();
  });

  // MYK9-1557: an undated class is "unknown", never silently "not today".
  it('says the day is unknown while a class has no trial date yet', () => {
    const undated = row('2026-10-24');
    renderRows([{ ...undated, classes: [makeClass({ trialDate: undefined })] }]);
    expect(screen.getByText(/waiting on a trial date/i)).toBeInTheDocument();
    expect(screen.getByText(/trial date not loaded yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/couldn't reach the server/i)).not.toBeInTheDocument();
  });

  it('drops the unknown note once the trial arrives', () => {
    const undated = row('2026-10-24');
    const { rerender } = renderRows([
      { ...undated, classes: [makeClass({ trialDate: undefined })] },
    ]);
    expect(screen.getByText(/waiting on a trial date/i)).toBeInTheDocument();
    rerender(
      <MyShowsList
        filteredEntries={toOrders([row('2026-10-24')], NOW)}
        source="confirmed"
        seenResultReleaseKeys={new Set<string>()}
        now={NOW}
        onCheckInDay={vi.fn()}
        onOpenCheckIn={vi.fn()}
        onOpenEdit={vi.fn()}
        onOpenReceipts={vi.fn()}
        onLeaveClass={vi.fn()}
      />
    );
    expect(screen.queryByText(/waiting on a trial date/i)).not.toBeInTheDocument();
  });
});

describe('My Shows — show day on missing values (MYK9-1557, MYK9-1655)', () => {
  const base = row('2026-10-24');

  it('says the day is unknown for a class with no trial date, never "nothing today"', () => {
    renderRows([{ ...base, classes: [makeUndatedClass()] }]);
    expect(screen.getByText(/waiting on a trial date/i)).toBeInTheDocument();
  });

  it('says nothing about an unknown day when an undated class sits beside one that runs today', () => {
    renderRows([{ ...base, classes: [makeUndatedClass(), makeClass({ id: 'c-dated' })] }]);
    expect(screen.queryByText(/waiting on a trial date/i)).not.toBeInTheDocument();
  });

  it('does not call a zoneless class today before Eastern reaches the trial day', () => {
    // 03:00Z on the 24th: Saturday in UTC, still Friday night in Eastern. The zoneless
    // class has a known date, so the card says nothing about an unknown day either.
    const fridayNightEastern = new Date('2026-10-24T03:00:00Z');
    renderRows([{ ...base, classes: [makeZonelessClass()] }], fridayNightEastern);
    expect(screen.queryByText(/waiting on a trial date/i)).not.toBeInTheDocument();
  });
});
