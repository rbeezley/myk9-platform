import { describe, expect, it } from 'vitest';
import {
  dayInZone,
  describeActivity,
  describeActor,
  filterActivity,
  groupByDay,
  timeInZone,
  dateTimeInZone,
  matchesActivitySearch,
  visibleActivity,
  zoneLabel,
} from './describe';
import type { ShowActivityRow } from './types';

function row(partial: Partial<ShowActivityRow> & Pick<ShowActivityRow, 'kind'>): ShowActivityRow {
  return {
    occurredAt: '2026-12-07T01:30:00Z',
    actorName: null,
    dogName: null,
    className: null,
    entryId: null,
    classId: null,
    trialId: null,
    detail: {},
    ...partial,
  };
}

describe('describeActivity', () => {
  it('names the dog, class, change and reason for a status change', () => {
    expect(
      describeActivity(
        row({
          kind: 'status_change',
          dogName: 'Hazel',
          className: 'Interior Advanced',
          detail: { previous: 'confirmed', new: 'withdrawn', reason: 'Dog is lame' },
        })
      )
    ).toBe('Hazel in Interior Advanced: Confirmed to Withdrawn (Dog is lame)');
  });

  it('lists the changed score fields by name and never a value', () => {
    const text = describeActivity(
      row({
        kind: 'score_change',
        dogName: 'Scout',
        className: 'Container Novice A',
        detail: { fields: ['final_placement', 'search_time_seconds'], tier: 'manager' },
      })
    );
    expect(text).toBe('Score changed for Scout in Container Novice A: placement, time');
  });

  it('says refunded for a refund and received for a payment', () => {
    expect(
      describeActivity(
        row({ kind: 'payment', detail: { payment_kind: 'refund', amount: -25, method: 'cash' } })
      )
    ).toBe('$25.00 refunded by cash');
    expect(
      describeActivity(
        row({ kind: 'payment', dogName: 'Willow', detail: { amount: 25, method: 'check' } })
      )
    ).toBe('$25.00 received by check for Willow');
  });

  it('describes a reversal as a corrected record, not a refund or a receipt', () => {
    for (const amount of [-25, 25]) {
      expect(
        describeActivity(
          row({ kind: 'payment', detail: { payment_kind: 'reversal', amount, method: 'cash' } })
        )
      ).toBe('$25.00 cash payment record reversed');
    }
  });

  it('describes registry sends, releases, sign-offs, close and reopen', () => {
    expect(describeActivity(row({ kind: 'registry_sent', detail: { organization: 'AKC' } }))).toBe(
      'Results file sent to AKC'
    );
    expect(
      describeActivity(row({ kind: 'results_released', className: 'Container Novice A' }))
    ).toBe('Container Novice A results released');
    expect(
      describeActivity(row({ kind: 'judge_signed_off', className: 'Container Novice A' }))
    ).toBe('Container Novice A initialled by the judge');
    expect(describeActivity(row({ kind: 'show_closed' }))).toBe('Show closed');
    expect(
      describeActivity(row({ kind: 'show_reopened', detail: { reason: 'Missed a class' } }))
    ).toBe('Show reopened: Missed a class');
  });
});

describe('time zone', () => {
  it('puts 01:30 UTC on the previous evening in Chicago', () => {
    expect(dayInZone('2026-12-07T01:30:00Z', 'America/Chicago')).toBe('2026-12-06');
    expect(timeInZone('2026-12-07T01:30:00Z', 'America/Chicago')).toBe('7:30 PM');
  });

  it('groups lines by the show-local day, keeping the order it was given', () => {
    const days = groupByDay(
      [
        row({ kind: 'email', occurredAt: '2026-12-07T15:00:00Z' }),
        row({ kind: 'email', occurredAt: '2026-12-07T01:30:00Z' }),
        row({ kind: 'email', occurredAt: '2026-12-06T20:00:00Z' }),
      ],
      'America/Chicago'
    );
    expect(days.map(d => [d.day, d.rows.length])).toEqual([
      ['2026-12-07', 1],
      ['2026-12-06', 2],
    ]);
  });
});

describe('filterActivity', () => {
  const rows = [row({ kind: 'payment' }), row({ kind: 'score_change' }), row({ kind: 'email' })];
  it('keeps everything for all, and only the group otherwise', () => {
    expect(filterActivity(rows, 'all')).toHaveLength(3);
    expect(filterActivity(rows, 'scores').map(r => r.kind)).toEqual(['score_change']);
    expect(filterActivity(rows, 'results')).toHaveLength(0);
  });
});

describe('describeActor and email wording', () => {
  it('does not repeat the word email', () => {
    expect(
      describeActivity(
        row({
          kind: 'email',
          detail: { email_type: 'show_lifecycle_email', recipient: 'a@b.c', status: 'delivered' },
        })
      )
    ).toBe('Show lifecycle email to a@b.c (delivered)');
    expect(
      describeActivity(row({ kind: 'email', detail: { email_type: 'heritage_confirmation' } }))
    ).toBe('Heritage confirmation email');
  });

  it('keeps a recorded name', () => {
    expect(describeActor(row({ kind: 'score_change', actorName: 'Jordan Ellis' }))).toBe(
      'Jordan Ellis'
    );
  });

  it('labels blanks by why no person was recorded', () => {
    // A missing name does not prove automation (a secretary's show message is also unnamed).
    expect(describeActor(row({ kind: 'email' }))).toBe('Not recorded');
    expect(describeActor(row({ kind: 'status_change' }))).toBe('Not recorded');
    expect(describeActor(row({ kind: 'show_closed' }))).toBe('Not recorded');
    expect(describeActor(row({ kind: 'score_change', detail: { tier: 'system' } }))).toBe('System');
    expect(describeActor(row({ kind: 'score_change', detail: { tier: 'passcode_judge' } }))).toBe(
      'Judge (passcode device)'
    );
    expect(describeActor(row({ kind: 'score_change', detail: { tier: 'manager' } }))).toBe(
      'Not recorded'
    );
  });
});

describe('activity search (MYK9-3253)', () => {
  const accepted = row({
    kind: 'status_change',
    actorName: 'Pat Smith',
    dogName: 'Willow',
    className: 'Container Novice',
    detail: { previous: 'pending', new: 'accepted' },
  });
  const email = row({ kind: 'email', detail: { email_type: 'confirmation' } });

  it('matches every word against what the line shows, ignoring case', () => {
    expect(matchesActivitySearch(accepted, 'willow novice')).toBe(true);
    expect(matchesActivitySearch(accepted, 'PAT accepted')).toBe(true);
    expect(matchesActivitySearch(accepted, 'willow interior')).toBe(false);
    expect(matchesActivitySearch(accepted, '   ')).toBe(true);
  });

  it('finds "Not recorded" lines by that label, since that is what the Who cell shows', () => {
    expect(matchesActivitySearch(email, 'not recorded')).toBe(true);
  });

  it('applies the kind filter, then the search', () => {
    expect(visibleActivity([accepted, email], 'emails', '')).toEqual([email]);
    expect(visibleActivity([accepted, email], 'all', 'willow')).toEqual([accepted]);
  });

  it('formats date and time in the show zone, with a short zone label', () => {
    expect(dateTimeInZone('2026-12-07T01:30:00Z', 'America/Chicago')).toBe('Dec 6, 7:30 PM');
    expect(zoneLabel('America/Chicago')).toBe('CT');
    expect(zoneLabel('Not/A_Zone')).toBe('Not/A Zone');
  });
});
