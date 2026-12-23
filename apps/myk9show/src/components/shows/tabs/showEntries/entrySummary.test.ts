import { describe, expect, it } from 'vitest';
import { fromPartial } from '@total-typescript/shoehorn';
import { EntryStatus } from '@/types/show-registration-types';
import type { EntryClass } from '@/pages/MyEntriesPage/modules/my-entries-types';
import { withFixtureKind } from '@/test/fixtures/entryClassKind';
import type { WaitListEntry } from '@/types/waitlist-types';
import { isBeforeShowDays, summarizeEntries } from './entrySummary';

const cls = (entryStatus: EntryStatus, day = '2030-10-26') =>
  withFixtureKind(
    fromPartial<EntryClass>({
      id: `${entryStatus}-${day}`,
      entryStatus,
      status: 'entered',
      trialDate: new Date(`${day}T00:00:00`),
      trialTimezone: 'America/Chicago',
    })
  );

const NOW = new Date('2030-10-01T12:00:00Z');
const place = (status: 'waiting' | 'offered') =>
  fromPartial<WaitListEntry>({ status, joinedVia: 'online' });

describe('summarizeEntries (MYK9-3365)', () => {
  it('never calls a pending class accepted or entered', () => {
    const summary = summarizeEntries(
      [cls(EntryStatus.ACCEPTED), cls(EntryStatus.PENDING)],
      [place('waiting')],
      'settled',
      NOW
    );

    expect(summary?.title).toBe('Entries submitted · 1 awaiting review');
    expect(summary?.detail).toBe(
      '1 class accepted. 1 class is not accepted yet. 1 waitlist place is not an entry yet.'
    );
    expect(summary?.steps.map(s => `${s.title}: ${s.detail}`)).toContain(
      'Secretary review: 1 class still pending.'
    );
    expect(`${summary?.title} ${summary?.detail}`).not.toMatch(/entered/i);
  });

  it('reports accepted classes once nothing is pending', () => {
    const summary = summarizeEntries([cls(EntryStatus.ACCEPTED)], [], 'balance-due', NOW);

    expect(summary?.title).toBe('1 class accepted');
    expect(summary?.steps[0]).toMatchObject({ title: 'Payment needed', done: false });
  });

  it('never says nothing is due while an offered spot is unpaid', () => {
    const summary = summarizeEntries(
      [cls(EntryStatus.ACCEPTED)],
      [place('offered')],
      'settled',
      NOW
    );

    expect(summary?.steps[0]).toMatchObject({ title: 'Payment needed', done: false });
  });

  it('claims nothing about payment it cannot confirm', () => {
    const summary = summarizeEntries([cls(EntryStatus.ACCEPTED)], [], 'unknown', NOW);

    expect(summary?.steps[0]?.detail).toBe('We cannot confirm payment right now.');
  });

  it('says nothing when there is no live class', () => {
    expect(summarizeEntries([], [], 'settled', NOW)).toBeNull();
  });
});

describe('isBeforeShowDays', () => {
  const now = new Date('2030-10-26T12:00:00Z');

  it('is false from the first trial day on, and true before it', () => {
    expect(isBeforeShowDays([cls(EntryStatus.ACCEPTED, '2030-10-27')], now)).toBe(true);
    expect(
      isBeforeShowDays(
        [cls(EntryStatus.ACCEPTED, '2030-10-26'), cls(EntryStatus.ACCEPTED, '2030-10-27')],
        now
      )
    ).toBe(false);
  });
});
